//! Bounded authenticated operations. IMAP cancellation shuts down its socket;
//! SMTP cancellation drops the asynchronous transport future.
use crate::Res;
use std::{
    cell::RefCell,
    io::{self, Read, Write},
    net::{Shutdown, TcpStream},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, Weak,
    },
    time::{Duration, Instant},
};

const MAX_OPERATIONS: usize = 8;
const MAX_PER_ACCOUNT: usize = 4;
const MAX_RECEIVE: usize = 48 * 1024 * 1024;
const DEADLINE: Duration = Duration::from_secs(120);

pub(crate) struct Operation {
    account: String,
    mutation: bool,
    cancelled: AtomicBool,
    deadline: Instant,
    socket: Mutex<Option<TcpStream>>,
}
impl Operation {
    fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        if let Ok(socket) = self.socket.lock() {
            let _ = socket
                .as_ref()
                .map(|stream| stream.shutdown(Shutdown::Both));
        }
    }
    pub(crate) fn check(&self) -> Res<()> {
        if self.cancelled.load(Ordering::Acquire) {
            return Err("Mail operation cancelled; refresh before retrying".into());
        }
        if Instant::now() >= self.deadline {
            self.cancel();
            return Err("Mail operation exceeded its time budget".into());
        }
        Ok(())
    }
    fn attach(&self, stream: &TcpStream) -> Res<()> {
        let mut socket = self.socket.lock().map_err(crate::err)?;
        self.check_without_lock()?;
        *socket = Some(stream.try_clone().map_err(crate::err)?);
        Ok(())
    }
    fn check_without_lock(&self) -> Res<()> {
        if self.cancelled.load(Ordering::Acquire) || Instant::now() >= self.deadline {
            return Err("Mail operation cancelled or timed out".into());
        }
        Ok(())
    }
}

#[derive(Default)]
pub(crate) struct Registry(Vec<Weak<Operation>>);
impl Registry {
    pub(crate) fn begin(&mut self, account: &str, mutation: bool) -> Res<Scope> {
        self.0.retain(|entry| entry.strong_count() != 0);
        let active: Vec<_> = self.0.iter().filter_map(Weak::upgrade).collect();
        if active.len() >= MAX_OPERATIONS
            || active.iter().filter(|op| op.account == account).count() >= MAX_PER_ACCOUNT
        {
            return Err("Too many mail operations; try again shortly".into());
        }
        if mutation && active.iter().any(|op| op.account == account && op.mutation) {
            return Err("Another mail change is in progress; refresh and retry".into());
        }
        let op = Arc::new(Operation {
            account: account.into(),
            mutation,
            cancelled: AtomicBool::new(false),
            deadline: Instant::now() + DEADLINE,
            socket: Mutex::new(None),
        });
        self.0.push(Arc::downgrade(&op));
        Ok(enter(Some(op)))
    }
    pub(crate) fn mutation_active(&self, id: &str) -> bool {
        self.0
            .iter()
            .filter_map(Weak::upgrade)
            .any(|op| op.account == id && op.mutation)
    }
    pub(crate) fn cancel_account(&self, id: &str) {
        for op in self.0.iter().filter_map(Weak::upgrade) {
            if op.account == id {
                op.cancel();
            }
        }
    }
    pub(crate) fn cancel_all(&self) {
        for op in self.0.iter().filter_map(Weak::upgrade) {
            op.cancel();
        }
    }
    pub(crate) fn expire(&self) {
        for op in self.0.iter().filter_map(Weak::upgrade) {
            if Instant::now() >= op.deadline {
                op.cancel();
            }
        }
    }
}
thread_local! {
    static CURRENT: RefCell<Option<Arc<Operation>>> = const { RefCell::new(None) };
}
pub(crate) struct Scope(Option<Arc<Operation>>);
impl Drop for Scope {
    fn drop(&mut self) {
        CURRENT.with(|slot| *slot.borrow_mut() = self.0.take());
    }
}
pub(crate) fn current() -> Option<Arc<Operation>> {
    CURRENT.with(|slot| slot.borrow().clone())
}
pub(crate) fn enter(op: Option<Arc<Operation>>) -> Scope {
    Scope(CURRENT.with(|slot| slot.replace(op)))
}
pub(crate) fn check() -> Res<()> {
    current().map_or(Ok(()), |op| op.check())
}
// Do not use the thread-local scope from an async task: it may run on another
// thread. Retain the registered operation until its transport future is dropped.
pub(crate) async fn cancelled(op: Option<Arc<Operation>>) {
    if let Some(op) = op {
        loop {
            if op.check().is_err() {
                return;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }
    std::future::pending::<()>().await;
}
pub(crate) fn cancel_current() {
    if let Some(op) = current() {
        op.cancel();
    }
}
pub(crate) fn detach() {
    let Some(op) = current() else {
        return;
    };
    let Ok(mut socket) = op.socket.lock() else {
        return;
    };
    *socket = None;
}
pub(crate) fn attach(stream: &TcpStream) -> Res<()> {
    current().map_or(Ok(()), |op| op.attach(stream))
}

/// Restrict cumulative decrypted response bytes, including dishonest IMAP
/// literals and unsolicited responses. The cap bounds stream reads, not all
/// allocations inside the parser.
pub(crate) struct Bounded<S> {
    inner: S,
    remaining: usize,
}
impl<S> Bounded<S> {
    pub(crate) fn new(inner: S) -> Self {
        Self {
            inner,
            remaining: MAX_RECEIVE,
        }
    }
}
fn io_check() -> io::Result<()> {
    check().map_err(io::Error::other)
}
impl<S: Read> Read for Bounded<S> {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        io_check()?;
        if out.is_empty() {
            return Ok(0);
        }
        if self.remaining == 0 {
            return Err(io::Error::other("IMAP response byte budget exceeded"));
        }
        let limit = out.len().min(self.remaining);
        let n = self.inner.read(&mut out[..limit])?;
        self.remaining -= n;
        io_check()?;
        Ok(n)
    }
}
impl<S: Write> Write for Bounded<S> {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        io_check()?;
        self.inner.write(data)
    }
    fn flush(&mut self) -> io::Result<()> {
        io_check()?;
        self.inner.flush()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lock_cancels_all_accounts_and_rejects_old_scopes() {
        let mut registry = Registry::default();
        let old = registry.begin("a", false).unwrap();
        let other = registry.begin("b", false).unwrap();
        registry.cancel_all();
        assert!(check().is_err());
        drop(other);
        assert!(check().is_err());
        drop(old);
        let new = registry.begin("a", false).unwrap();
        assert!(check().is_ok());
        drop(new);
    }
    #[test]
    fn removing_one_account_does_not_cancel_another() {
        let mut registry = Registry::default();
        let first = registry.begin("a", false).unwrap();
        let other = registry.begin("b", false).unwrap();
        registry.cancel_account("a");
        assert!(check().is_ok());
        drop(other);
        assert!(check().is_err());
        drop(first);
    }
    #[test]
    fn mutations_do_not_overlap_on_one_account() {
        let mut registry = Registry::default();
        let first = registry.begin("a", true).unwrap();
        assert!(registry.begin("a", true).is_err());
        let second = registry.begin("b", true).unwrap();
        drop(second);
        drop(first);
        assert!(registry.begin("a", true).is_ok());
    }
    #[test]
    fn sent_copy_handoff_preserves_mutation_and_vault_cancellation() {
        let mut registry = Registry::default();
        let submission = registry.begin("vault", true).unwrap();
        let operation = current().unwrap();
        drop(submission);
        assert!(current().is_none());
        assert!(registry.mutation_active("vault"));
        assert!(registry.begin("vault", true).is_err());
        // A lock while the worker is queued must invalidate the handed-off scope.
        registry.cancel_all();
        std::thread::spawn(move || {
            let _scope = enter(Some(operation));
            assert!(check().is_err());
        })
        .join()
        .unwrap();
        assert!(!registry.mutation_active("vault"));
        let _new = registry.begin("vault", true).unwrap();
        assert!(check().is_ok());
    }
    #[test]
    fn cancellation_shuts_down_registered_socket() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        let (mut peer, _) = listener.accept().unwrap();
        peer.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut registry = Registry::default();
        let _scope = registry.begin("vault", false).unwrap();
        attach(&client).unwrap();
        registry.cancel_all();
        assert!(check().is_err());
        assert_eq!(peer.read(&mut [0; 1]).unwrap(), 0);
    }
    #[test]
    fn async_cancellation_observes_registered_vault_scope() {
        let mut registry = Registry::default();
        let _scope = registry.begin("vault", false).unwrap();
        let operation = current().unwrap();
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_time()
            .build()
            .unwrap();
        runtime.block_on(async {
            assert!(tokio::time::timeout(
                Duration::from_millis(20),
                cancelled(Some(operation.clone()))
            )
            .await
            .is_err());
            registry.cancel_all();
            tokio::time::timeout(Duration::from_secs(1), cancelled(Some(operation)))
                .await
                .unwrap();
        });
    }
    #[test]
    fn receive_budget_never_reads_beyond_limit() {
        let mut stream = Bounded {
            inner: &b"abcdef"[..],
            remaining: 3,
        };
        let mut out = [0; 8];
        assert_eq!(stream.read(&mut out).unwrap(), 3);
        assert!(stream.read(&mut out).is_err());
    }
}
