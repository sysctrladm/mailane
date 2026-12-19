//! Bridge the released IMAP client to Mailane's existing synchronous workers.
//! No reactor, new worker thread or unbounded socket is introduced. Polling is
//! intentionally blocking on the existing worker, retaining its registered
//! cancellation scope, TLS timeouts and cumulative receive budget.
use crate::Res;
use async_imap::types::{Flag, Mailbox, NameAttribute};
use chrono::{DateTime, FixedOffset};
use futures_executor::block_on;
use imap_proto::{
    rfc3501::{
        body::{MessageSection, SectionPath},
        AttributeValue, Capability, ResponseCode, Status,
    },
    rfc4315::UidSetMember,
    MailboxDatum, Response,
};
use native_tls::TlsStream;
use std::{
    collections::HashSet,
    fmt,
    io::{self, Read, Write},
    net::TcpStream,
    pin::Pin,
    task::{Context, Poll},
};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};

pub(crate) struct BlockingIo<T>(pub(crate) T);

impl<T> fmt::Debug for BlockingIo<T> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Bounded IMAP transport")
    }
}

impl<T: Read + Unpin> AsyncRead for BlockingIo<T> {
    fn poll_read(
        self: Pin<&mut Self>,
        _: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        if buf.remaining() == 0 {
            return Poll::Ready(Ok(()));
        }
        let count = self.get_mut().0.read(buf.initialize_unfilled())?;
        if count == 0 {
            return Poll::Ready(Err(io::Error::new(
                io::ErrorKind::UnexpectedEof,
                "IMAP connection closed before command completion",
            )));
        }
        buf.advance(count);
        Poll::Ready(Ok(()))
    }
}

impl<T: Write + Unpin> AsyncWrite for BlockingIo<T> {
    fn poll_write(
        self: Pin<&mut Self>,
        _: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        Poll::Ready(self.get_mut().0.write(buf))
    }

    fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        Poll::Ready(self.get_mut().0.flush())
    }

    fn poll_shutdown(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<io::Result<()>> {
        // The owning session drops the TLS stream/socket after logout or error.
        Poll::Ready(self.get_mut().0.flush())
    }
}

type Transport = crate::network::Bounded<TlsStream<TcpStream>>;
type ImapResult<T> = async_imap::error::Result<T>;

// Keep only the fields Mailane consumes. The protocol parser owns the wire
// grammar; this adapter never tries to recognize tagged replies inside literals.
pub(crate) struct FolderName {
    name: String,
    attributes: Vec<NameAttribute<'static>>,
    delimiter: Option<String>,
}

impl FolderName {
    pub(crate) fn name(&self) -> &str {
        &self.name
    }

    pub(crate) fn attributes(&self) -> &[NameAttribute<'_>] {
        &self.attributes
    }

    pub(crate) fn delimiter(&self) -> Option<&str> {
        self.delimiter.as_deref()
    }
}

#[derive(Default)]
pub(crate) struct FetchedMessage {
    pub(crate) uid: Option<u32>,
    pub(crate) size: Option<u32>,
    flags: Vec<Flag<'static>>,
    header: Option<Vec<u8>>,
    body: Option<Vec<u8>>,
    date: Option<DateTime<FixedOffset>>,
}

impl FetchedMessage {
    fn from_attributes(attributes: &[AttributeValue<'_>]) -> Self {
        let mut message = Self::default();
        for attribute in attributes {
            match attribute {
                AttributeValue::Uid(uid) => message.uid = Some(*uid),
                AttributeValue::Rfc822Size(size) => message.size = Some(*size),
                AttributeValue::Flags(flags) => {
                    message.flags = flags
                        .iter()
                        .map(|flag| Flag::from(flag.to_string()))
                        .collect();
                }
                AttributeValue::InternalDate(date) => {
                    message.date =
                        DateTime::parse_from_str(date.trim(), "%e-%b-%Y %H:%M:%S %z").ok();
                }
                AttributeValue::BodySection {
                    section,
                    index: None,
                    data: Some(data),
                } => match section {
                    Some(SectionPath::Full(MessageSection::Header)) => {
                        message.header = Some(data.to_vec());
                    }
                    None => message.body = Some(data.to_vec()),
                    _ => {}
                },
                AttributeValue::Rfc822Header(Some(data)) => message.header = Some(data.to_vec()),
                AttributeValue::Rfc822(Some(data)) => message.body = Some(data.to_vec()),
                _ => {}
            }
        }
        message
    }

    pub(crate) fn flags(&self) -> &[Flag<'_>] {
        &self.flags
    }

    pub(crate) fn header(&self) -> Option<&[u8]> {
        self.header.as_deref()
    }

    pub(crate) fn body(&self) -> Option<&[u8]> {
        self.body.as_deref()
    }

    pub(crate) fn internal_date(&self) -> Option<DateTime<FixedOffset>> {
        self.date
    }
}

type UidMoveMapping = Option<(u32, Vec<(u32, u32)>)>;

pub(crate) struct Session<T: Read + Write + Unpin = Transport> {
    inner: async_imap::Session<BlockingIo<T>>,
    usable: bool,
}

impl<T: Read + Write + Unpin + Send> Session<T> {
    pub(crate) fn login(stream: BlockingIo<T>, username: &str, password: &str) -> Res<Self> {
        block_on(async {
            let mut client = async_imap::Client::new(stream);
            let greeting = client
                .read_response()
                .await
                .map_err(|_| "IMAP greeting failed".to_string())?;
            if !greeting.as_ref().is_some_and(|response| {
                matches!(
                    response.parsed(),
                    Response::Data {
                        status: Status::Ok,
                        ..
                    }
                )
            }) {
                return Err("IMAP server did not accept the connection".into());
            }
            client
                .login(username, password)
                .await
                .map(|inner| Self {
                    inner,
                    usable: true,
                })
                .map_err(|_| {
                    "IMAP login failed; check your app password and server settings".into()
                })
        })
    }

    fn ensure_usable(&self) -> ImapResult<()> {
        if self.usable {
            Ok(())
        } else {
            Err(io::Error::other("IMAP session lost synchronization").into())
        }
    }

    // async-imap 0.12's streaming helpers discard the matching tagged status.
    // Read typed responses directly and only report success on our tag's OK.
    // A disconnected or desynchronized session cannot issue another command.
    fn checked_command(
        &mut self,
        command: &str,
        mut accept: impl FnMut(&Response<'_>),
    ) -> ImapResult<()> {
        self.ensure_usable()?;
        if command.contains(['\r', '\n', '\0']) {
            return Err(io::Error::other("Invalid IMAP command input").into());
        }
        self.usable = false;
        block_on(async {
            let expected = self.inner.run_command(command).await?;
            loop {
                let reply = self.inner.read_response().await?.ok_or_else(|| {
                    io::Error::new(io::ErrorKind::UnexpectedEof, "IMAP completion missing")
                })?;
                match reply.parsed() {
                    Response::Done { tag, status, .. } => {
                        if tag != &expected {
                            return Err(io::Error::other("Unexpected IMAP completion tag").into());
                        }
                        self.usable = true;
                        return match status {
                            Status::Ok => {
                                accept(reply.parsed());
                                Ok(())
                            }
                            Status::No => {
                                Err(async_imap::error::Error::No("IMAP command refused".into()))
                            }
                            Status::Bad => Err(async_imap::error::Error::Bad(
                                "IMAP command rejected".into(),
                            )),
                            _ => {
                                self.usable = false;
                                Err(io::Error::other("Unexpected IMAP completion status").into())
                            }
                        };
                    }
                    Response::Data {
                        status: Status::Bye,
                        ..
                    } => {
                        return Err(io::Error::other("IMAP server closed the session").into());
                    }
                    Response::Continue { .. } => {
                        return Err(io::Error::other("Unexpected IMAP continuation").into());
                    }
                    response => accept(response),
                }
            }
        })
    }

    pub(crate) fn logout(&mut self) -> ImapResult<()> {
        self.ensure_usable()?;
        block_on(self.inner.logout())
    }

    pub(crate) fn list(&mut self) -> ImapResult<Vec<FolderName>> {
        let mut names = Vec::new();
        self.checked_command("LIST \"\" \"*\"", |response| {
            if let Response::MailboxData(MailboxDatum::List(data)) = response {
                names.push(FolderName {
                    name: data.name.to_string(),
                    attributes: data
                        .name_attributes
                        .iter()
                        .cloned()
                        .map(NameAttribute::into_owned)
                        .collect(),
                    delimiter: data.delimiter.as_deref().map(str::to_owned),
                });
            }
        })?;
        Ok(names)
    }

    pub(crate) fn select(&mut self, folder: impl AsRef<str>) -> ImapResult<Mailbox> {
        self.ensure_usable()?;
        block_on(self.inner.select(folder))
    }

    pub(crate) fn examine(&mut self, folder: impl AsRef<str>) -> ImapResult<Mailbox> {
        self.ensure_usable()?;
        block_on(self.inner.examine(folder))
    }

    pub(crate) fn status(
        &mut self,
        folder: impl AsRef<str>,
        query: impl AsRef<str>,
    ) -> ImapResult<Mailbox> {
        self.ensure_usable()?;
        block_on(self.inner.status(folder, query))
    }

    pub(crate) fn supports_uidplus(&mut self) -> ImapResult<bool> {
        let mut supported = false;
        self.checked_command("CAPABILITY", |response| {
            if let Response::Capabilities(capabilities) = response {
                supported |= capabilities.iter().any(|capability| {
                    matches!(capability, Capability::Atom(value) if value.eq_ignore_ascii_case("UIDPLUS"))
                });
            }
        })?;
        Ok(supported)
    }

    pub(crate) fn create(&mut self, folder: impl AsRef<str>) -> ImapResult<()> {
        self.ensure_usable()?;
        block_on(self.inner.create(folder))
    }

    pub(crate) fn rename(&mut self, from: impl AsRef<str>, to: impl AsRef<str>) -> ImapResult<()> {
        self.ensure_usable()?;
        block_on(self.inner.rename(from, to))
    }

    pub(crate) fn delete(&mut self, folder: impl AsRef<str>) -> ImapResult<()> {
        self.ensure_usable()?;
        block_on(self.inner.delete(folder))
    }

    pub(crate) fn uid_search(&mut self, query: impl AsRef<str>) -> ImapResult<HashSet<u32>> {
        let mut uids = HashSet::new();
        let mut received_search = false;
        self.checked_command(&format!("UID SEARCH {}", query.as_ref()), |response| {
            if let Response::MailboxData(MailboxDatum::Search(matches)) = response {
                received_search = true;
                uids.extend(matches.iter().copied());
            }
        })?;
        if !received_search {
            return Err(io::Error::other("IMAP server omitted the SEARCH result").into());
        }
        Ok(uids)
    }

    pub(crate) fn uid_fetch(
        &mut self,
        set: impl AsRef<str>,
        query: impl AsRef<str>,
    ) -> ImapResult<Vec<FetchedMessage>> {
        let mut messages = Vec::new();
        self.checked_command(
            &format!("UID FETCH {} {}", set.as_ref(), query.as_ref()),
            |response| {
                if let Response::Fetch(_, attributes) = response {
                    messages.push(FetchedMessage::from_attributes(attributes));
                }
            },
        )?;
        Ok(messages)
    }

    pub(crate) fn uid_store(
        &mut self,
        set: impl AsRef<str>,
        query: impl AsRef<str>,
    ) -> ImapResult<()> {
        self.checked_command(
            &format!("UID STORE {} {}", set.as_ref(), query.as_ref()),
            |_| {},
        )
    }

    pub(crate) fn uid_expunge(&mut self, set: impl AsRef<str>) -> ImapResult<()> {
        self.checked_command(&format!("UID EXPUNGE {}", set.as_ref()), |_| {})
    }

    pub(crate) fn uid_mv(
        &mut self,
        set: impl AsRef<str>,
        folder: impl AsRef<str>,
    ) -> ImapResult<()> {
        self.ensure_usable()?;
        block_on(self.inner.uid_mv(set, folder))
    }

    // UID MOVE returns COPYUID when the server supports UID mapping. Accept only
    // a bounded, complete mapping for the exact requested set. A successful move
    // without COPYUID still succeeds, but cannot be safely undone.
    pub(crate) fn uid_move_mapping(
        &mut self,
        uids: &[u32],
        folder: &str,
    ) -> ImapResult<UidMoveMapping> {
        let set = uids
            .iter()
            .map(u32::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let quoted = folder.replace('\\', "\\\\").replace('"', "\\\"");
        let mut mapping = None;
        let mut conflict = false;
        self.checked_command(&format!("UID MOVE {set} \"{quoted}\""), |response| {
            let outcome = match response {
                Response::Done {
                    status: Status::Ok,
                    outcome,
                    ..
                }
                | Response::Data {
                    status: Status::Ok,
                    outcome,
                } => outcome,
                _ => return,
            };
            if let Some(ResponseCode::CopyUid(validity, from, to)) = &outcome.code {
                let next = copy_uid_mapping(uids, *validity, from, to);
                if next.is_none() || (mapping.is_some() && mapping != next) {
                    conflict = true;
                }
                mapping = next;
            }
        })?;
        Ok(if conflict { None } else { mapping })
    }

    pub(crate) fn append_seen(&mut self, folder: &str, raw: &[u8]) -> ImapResult<()> {
        self.ensure_usable()?;
        block_on(self.inner.append(folder, Some("(\\Seen)"), None, raw))
    }
}

fn expand_uid_set(set: &[UidSetMember], limit: usize) -> Option<Vec<u32>> {
    let mut out = Vec::new();
    for member in set {
        match member {
            UidSetMember::Uid(uid) => out.push(*uid),
            UidSetMember::UidRange(range) => {
                let first = *range.start();
                let last = *range.end();
                if u64::from(first.abs_diff(last)) + 1 > limit.saturating_sub(out.len()) as u64 {
                    return None;
                }
                if first <= last {
                    out.extend(first..=last);
                } else {
                    out.extend((last..=first).rev());
                }
            }
        }
        if out.len() > limit {
            return None;
        }
    }
    Some(out)
}

fn copy_uid_mapping(
    requested: &[u32],
    validity: u32,
    source: &[UidSetMember],
    destination: &[UidSetMember],
) -> UidMoveMapping {
    if requested.is_empty() || requested.len() > 100 || validity == 0 {
        return None;
    }
    let from = expand_uid_set(source, requested.len())?;
    let to = expand_uid_set(destination, requested.len())?;
    if from.len() != requested.len()
        || to.len() != requested.len()
        || from.contains(&0)
        || to.contains(&0)
        || from.iter().copied().collect::<HashSet<_>>() != requested.iter().copied().collect()
        || from.iter().copied().collect::<HashSet<_>>().len() != requested.len()
        || to.iter().copied().collect::<HashSet<_>>().len() != requested.len()
    {
        return None;
    }
    Some((validity, from.into_iter().zip(to).collect()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    struct Scripted(Cursor<Vec<u8>>);

    impl Read for Scripted {
        fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
            self.0.read(buf)
        }
    }

    impl Write for Scripted {
        fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
            Ok(buf.len())
        }

        fn flush(&mut self) -> io::Result<()> {
            Ok(())
        }
    }

    fn session(replies: &str) -> Session<Scripted> {
        let input = format!("* OK ready\r\nA0001 OK logged in\r\n{replies}");
        Session::login(
            BlockingIo(Scripted(Cursor::new(input.into_bytes()))),
            "user",
            "password",
        )
        .unwrap()
    }

    #[test]
    fn move_receipts_require_success_and_exact_server_uids() {
        let mut s = session("* OK [COPYUID 42 7:8 91:92] moved\r\nA0002 OK done\r\nA0003 OK no mapping\r\nA0004 NO [COPYUID 42 7 91] refused\r\nA0005 OK [COPYUID 43 7 109] moved\r\n");
        assert_eq!(
            s.uid_move_mapping(&[7, 8], "Trash").unwrap(),
            Some((42, vec![(7, 91), (8, 92)]))
        );
        assert_eq!(s.uid_move_mapping(&[7], "Trash").unwrap(), None);
        assert!(s.uid_move_mapping(&[7], "Trash").is_err());
        assert_eq!(
            s.uid_move_mapping(&[7], "Trash").unwrap(),
            Some((43, vec![(7, 109)]))
        );
        assert!(copy_uid_mapping(&[7], 1, &[8.into()], &[9.into()]).is_none());
        assert!(copy_uid_mapping(&[7], 1, &[(1..=u32::MAX).into()], &[9.into()]).is_none());
    }

    #[test]
    fn search_requires_tagged_success_even_after_partial_results() {
        let mut s = session(
            "* SEARCH 7 9\r\nA0002 OK done\r\n* SEARCH 7\r\nA0003 NO refused\r\n* SEARCH\r\nA0004 OK done\r\n",
        );
        assert_eq!(s.uid_search("ALL").unwrap(), HashSet::from([7, 9]));
        assert!(s.uid_search("ALL").is_err());
        assert!(s.uid_search("ALL").unwrap().is_empty());
    }

    #[test]
    fn fetch_preserves_fields_and_rejects_failed_completion() {
        let mut s = session(
            "* 1 FETCH (UID 7 FLAGS (\\Seen) RFC822.SIZE 12)\r\nA0002 OK done\r\n* 1 FETCH (UID 7)\r\nA0003 BAD rejected\r\n",
        );
        let messages = s.uid_fetch("7", "(UID FLAGS RFC822.SIZE)").unwrap();
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0].uid, Some(7));
        assert_eq!(messages[0].size, Some(12));
        assert!(messages[0].flags().contains(&Flag::Seen));
        assert!(s.uid_fetch("7", "(UID)").is_err());
    }

    #[test]
    fn failed_mutations_and_incomplete_commands_never_succeed() {
        let mut s = session("A0002 NO refused\r\nA0003 BAD rejected\r\nA0099 OK wrong tag\r\n");
        assert!(s.uid_store("7", "+FLAGS.SILENT (\\Deleted)").is_err());
        assert!(s.uid_expunge("7").is_err());
        assert!(s.uid_search("ALL").is_err());
        assert!(!s.usable);
        assert!(s.uid_search("ALL").is_err());
        let mut s = session("* SEARCH 7\r\n");
        assert!(s.uid_search("ALL").is_err());
        assert!(!s.usable);
    }

    #[test]
    fn folder_list_and_capabilities_require_success() {
        let mut s = session(
            "* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\nA0002 OK done\r\n* CAPABILITY IMAP4rev1 UIDPLUS\r\nA0003 NO refused\r\n* CAPABILITY IMAP4rev1 UIDPLUS\r\nA0004 OK done\r\n",
        );
        let folders = s.list().unwrap();
        assert_eq!(folders[0].name(), "INBOX");
        assert_eq!(folders[0].delimiter(), Some("/"));
        assert!(s.supports_uidplus().is_err());
        assert!(s.supports_uidplus().unwrap());
    }
}
