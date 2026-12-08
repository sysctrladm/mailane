//! Versioned, authenticated credential storage. No password or unlock key in SQLite.
use crate::{Res,err};
use argon2::{Argon2,Algorithm,Version,Params};
use chacha20poly1305::{XChaCha20Poly1305,XNonce,KeyInit,aead::{Aead,Payload}};
use serde::{Serialize,Deserialize};
use rand_core::{OsRng,RngCore};
use std::{collections::BTreeMap,fs,io::{Read,Write},path::{Path,PathBuf},os::unix::fs::OpenOptionsExt,time::Instant};
use zeroize::{Zeroize,Zeroizing};
const LIMIT:u64=8*1024*1024;
const FORMAT:u32=1;
#[derive(Clone,Serialize,Deserialize)]
struct Sealed {nonce:[u8;24],cipher:Vec<u8>}
#[derive(Clone,Serialize,Deserialize)]
struct FileData {version:u32,id:String,salt:[u8;16],wrapped:Sealed,contents:Sealed,#[serde(default)] touch:bool,#[serde(default,skip_serializing_if="Option::is_none")] biometric:Option<Vec<u8>>}
#[derive(Default,Serialize,Deserialize)]
struct Secrets(BTreeMap<String,String>);
impl Drop for Secrets {fn drop(&mut self){for v in self.0.values_mut(){v.zeroize();}}}
struct Open {id:String,key:Zeroizing<[u8;32]>,secrets:Secrets,since:Instant}
pub struct Vault {path:PathBuf,open:Option<Open>,pub warning:Option<String>}
fn random<const N:usize>()->Res<[u8;N]>{let mut bytes=[0;N];OsRng.try_fill_bytes(&mut bytes).map_err(|_|"Secure random generator unavailable".to_string())?;Ok(bytes)}
fn derive(password:&str,salt:&[u8;16])->Res<Zeroizing<[u8;32]>>{if password.len()>1024{return Err("Master password too long".into());}let mut key=Zeroizing::new([0;32]);let params=Params::new(65536,3,1,Some(32)).map_err(err)?;Argon2::new(Algorithm::Argon2id,Version::V0x13,params).hash_password_into(password.as_bytes(),salt,&mut *key).map_err(|_|"Vault key derivation failed".to_string())?;Ok(key)}
fn aad(id:&str,kind:&str)->Vec<u8>{format!("Mailane/vault/v1/{id}/{kind}").into_bytes()}
fn seal(key:&[u8;32],data:&[u8],id:&str,kind:&str)->Res<Sealed>{let nonce=random()?;let c=XChaCha20Poly1305::new_from_slice(key).map_err(|_|"Invalid vault encryption key".to_string())?;let cipher=c.encrypt(XNonce::from_slice(&nonce),Payload{msg:data,aad:&aad(id,kind)}).map_err(|_|"Vault encryption failed".to_string())?;Ok(Sealed{nonce,cipher})}
fn unseal(key:&[u8;32],s:&Sealed,id:&str,kind:&str)->Res<Zeroizing<Vec<u8>>>{let c=XChaCha20Poly1305::new_from_slice(key).map_err(|_|"Invalid vault encryption key".to_string())?;Ok(Zeroizing::new(c.decrypt(XNonce::from_slice(&s.nonce),Payload{msg:&s.cipher,aad:&aad(id,kind)}).map_err(|_|"Incorrect master password or damaged vault".to_string())?))}
fn read(path:&Path)->Res<FileData>{let mut bytes=Vec::new();fs::File::open(path).map_err(err)?.take(LIMIT+1).read_to_end(&mut bytes).map_err(err)?;if bytes.len() as u64>LIMIT{return Err("Vault exceeds size limit".into());}let f:FileData=serde_json::from_slice(&bytes).map_err(|_|"Invalid vault file".to_string())?;if f.version!=FORMAT||f.biometric.as_ref().is_some_and(|b|b.is_empty()||b.len()>16384)||uuid::Uuid::parse_str(&f.id).is_err()||f.wrapped.cipher.len()!=48{return Err("Unsupported or damaged vault".into());}Ok(f)}
fn write(path:&Path,f:&FileData)->Res<()>{let bytes=serde_json::to_vec(f).map_err(err)?;if bytes.len() as u64>LIMIT{return Err("Vault exceeds size limit".into());}let dir=path.parent().ok_or("Invalid vault path")?;let tmp=dir.join(format!(".mailane-vault-{}.tmp",uuid::Uuid::new_v4()));let result=(||{let mut file=fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&tmp).map_err(err)?;file.write_all(&bytes).map_err(err)?;file.sync_all().map_err(err)?;fs::rename(&tmp,path).map_err(err)?;let _=fs::File::open(dir).and_then(|f|f.sync_all());Ok(())})();if result.is_err(){let _=fs::remove_file(tmp);}result}
fn decode(f:&FileData,key:Zeroizing<[u8;32]>)->Res<Open>{let plain=unseal(&key,&f.contents,&f.id,"credentials")?;let secrets=serde_json::from_slice(&plain).map_err(|_|"Invalid vault credentials".to_string())?;Ok(Open{id:f.id.clone(),key,secrets,since:Instant::now()})}
fn unlock_file(f:&FileData,password:&str)->Res<Open>{let pw=derive(password,&f.salt)?;let raw=unseal(&pw,&f.wrapped,&f.id,"key")?;let mut key=Zeroizing::new([0;32]);if raw.len()!=32{return Err("Invalid vault key".into());}key.copy_from_slice(&raw);decode(f,key)}
fn fresh_file(password:&str,secrets:&Secrets)->Res<FileData>{let id=uuid::Uuid::new_v4().to_string();let salt=random()?;let pw=derive(password,&salt)?;let key=Zeroizing::new(random::<32>()?);let plain=Zeroizing::new(serde_json::to_vec(secrets).map_err(err)?);let f=FileData{version:FORMAT,id:id.clone(),salt,wrapped:seal(&pw,&*key,&id,"key")?,contents:seal(&key,&plain,&id,"credentials")?,touch:false,biometric:None};let verified=decode(&f,key)?;if verified.secrets.0!=secrets.0{return Err("Vault verification failed".into());}Ok(f)}
fn new_password(p:&str)->Res<()>{if p.chars().count()<12||p.len()>1024{return Err("Choose a master password of at least 12 characters (maximum 1024 bytes)".into());}Ok(())}
impl Vault {
 pub fn new(path:PathBuf)->Self{Self{path,open:None,warning:None}}
 pub fn exists(&self)->bool{self.path.exists()}
 pub fn unlocked(&self)->bool{self.open.is_some()}
 pub fn touch_enabled(&self)->bool{read(&self.path).map(|f|f.biometric.is_some()).unwrap_or(false)}
 pub fn create(&mut self,password:&str)->Res<()>{if self.exists(){return Err("Vault already exists".into());}new_password(password)?;let f=fresh_file(password,&Secrets::default())?;write(&self.path,&f)?;self.open=Some(unlock_file(&read(&self.path)?,password)?);Ok(())}
 pub fn unlock(&mut self,password:&str)->Res<()>{let f=read(&self.path)?;self.open=Some(unlock_file(&f,password)?);Ok(())}
 pub fn lock(&mut self){self.open=None;}
 pub fn elapsed(&self)->f64{self.open.as_ref().map(|o|o.since.elapsed().as_secs_f64()).unwrap_or(0.0)}
 pub fn get(&self,id:&str)->Res<Zeroizing<String>>{let o=self.open.as_ref().ok_or("Credential Vault Locked. Unlock it in Settings.")?;o.secrets.0.get(id).map(|s|Zeroizing::new(s.clone())).ok_or_else(||"Credential missing from vault. Edit the account and re-enter its password.".into())}
 pub fn contains(&self,id:&str)->bool{self.open.as_ref().is_some_and(|o|o.secrets.0.contains_key(id))}
 pub fn put(&mut self,id:&str,password:Option<&str>)->Res<()>{let o=self.open.as_mut().ok_or("Credential Vault Locked. Unlock it in Settings.")?;let mut next=Secrets(o.secrets.0.clone());if let Some(mut old)=next.0.remove(id){old.zeroize();}if let Some(p)=password{next.0.insert(id.into(),p.into());}let mut f=read(&self.path)?;if f.id!=o.id{return Err("Vault changed on disk. Lock and reopen it.".into());}let plain=Zeroizing::new(serde_json::to_vec(&next).map_err(err)?);f.contents=seal(&o.key,&plain,&f.id,"credentials")?;write(&self.path,&f)?;let verified=decode(&read(&self.path)?,o.key.clone())?;if verified.secrets.0!=next.0{return Err("Vault write verification failed".into());}o.secrets=next;Ok(())}
 // Re-key on restore/password change. A previously enrolled biometric key cannot open the new file.
 fn retire_touch(&mut self,previous:Option<FileData>){self.warning=None;if let Some(f)=previous{if f.touch&&native::remove(&f.id).is_err(){self.warning=Some("The old biometric item could not be removed from macOS. It cannot unlock the new vault; remove it in Keychain Access if available.".into());}}}
 pub fn change_password(&mut self,old:&str,new:&str)->Res<()>{new_password(new)?;let previous=read(&self.path)?;let verified=unlock_file(&previous,old)?;if !self.unlocked(){return Err("Unlock the vault first".into());}let f=fresh_file(new,&verified.secrets)?;let opened=unlock_file(&f,new)?;write(&self.path,&f)?;self.open=Some(opened);self.retire_touch(Some(previous));Ok(())}
 pub fn export(&self,path:&Path)->Res<()>{let mut f=read(&self.path)?;f.touch=false;f.biometric=None;if path==self.path||fs::canonicalize(path).ok().is_some_and(|p|fs::canonicalize(&self.path).ok()==Some(p)){return Err("Choose a separate backup location".into());}write(path,&f)}
 pub fn restore(&mut self,path:&Path,password:&str,required:&[String])->Res<()>{let backup=read(path)?;let opened=unlock_file(&backup,password)?;if required.iter().any(|id|!opened.secrets.0.contains_key(id)){return Err("Backup does not contain every current vault account; restore cancelled".into());}let previous=read(&self.path).ok();let had_unreadable=self.exists()&&previous.is_none();let f=fresh_file(password,&opened.secrets)?;let opened=unlock_file(&f,password)?;write(&self.path,&f)?;self.open=Some(opened);self.retire_touch(previous);if had_unreadable{self.warning=Some("The previous vault header was unreadable. Any old biometric item must be removed manually if present.".into());}Ok(())}
 pub fn reset(&mut self)->Res<()>{let previous=read(&self.path).ok();let had_unreadable=self.exists()&&previous.is_none();if self.exists(){fs::remove_file(&self.path).map_err(err)?;}self.lock();self.retire_touch(previous);if had_unreadable{self.warning=Some("The previous vault header was unreadable. Any old biometric item must be removed manually if present.".into());}Ok(())}
 pub fn enable_touch(&mut self,password:&str)->Res<()>{let mut f=read(&self.path)?;if !self.unlocked(){return Err("Unlock the vault first".into());}let o=unlock_file(&f,password)?;if f.biometric.is_some(){return Ok(());}if f.touch{let next=fresh_file(password,&o.secrets)?;let opened=unlock_file(&next,password)?;let record=native::enroll(&next.id,&opened.key)?;let checked=native::retrieve(&next.id,&record)?;if &*checked!=&*opened.key{return Err("Touch ID verification failed".into());}let mut next=next;next.biometric=Some(record);write(&self.path,&next)?;self.open=Some(opened);self.retire_touch(Some(f));return Ok(());}let record=native::enroll(&f.id,&o.key)?;let checked=native::retrieve(&f.id,&record)?;if &*checked!=&*o.key{return Err("Touch ID verification failed; use your master password".into());}f.biometric=Some(record);write(&self.path,&f)?;Ok(())}
 pub fn unlock_touch(&mut self)->Res<()>{let f=read(&self.path)?;let record=f.biometric.as_ref().ok_or("Touch ID is not enabled. Unlock with your master password and enroll again.")?;self.open=Some(decode(&f,native::retrieve(&f.id,record)?)?);Ok(())}
 // Rotate the vault key: a copied device-bound record cannot unlock the current vault after disabling biometrics.
 pub fn disable_touch(&mut self,password:&str)->Res<()>{let f=read(&self.path)?;if f.biometric.is_some()||f.touch{self.change_password(password,password)?;}Ok(())}

}
pub mod native {
 use super::*;use std::ffi::CString;
 extern "C" {fn mailane_enclave_status()->i32;fn mailane_enclave_wrap(id:*const std::ffi::c_char,key:*const u8,output:*mut u8,capacity:usize,written:*mut usize)->i32;fn mailane_enclave_unwrap(id:*const std::ffi::c_char,record:*const u8,len:usize,key:*mut u8)->i32;fn mailane_touch_delete(id:*const std::ffi::c_char)->i32;fn mailane_lock_observe();fn mailane_lock_pending()->i32;fn mailane_idle_seconds()->f64;}
 pub fn reason(code:i32)->String{match code{
 -34018=>"macOS denied the biometric operation (missing signing entitlement, -34018). Use your master password.".into(),
 -25291=>"Touch ID is currently unavailable or not configured on this Mac. Use your master password.".into(),
 -128=>"Touch ID authentication was cancelled. Use your master password or try again.".into(),
 -25293=>"Touch ID authentication failed. Use your master password or try again.".into(),
 -25300=>"The biometric unlock item is missing. Use your master password and re-enroll Touch ID.".into(),
 _=>format!("Touch ID operation failed (macOS status {code}). Use your master password.")}}
 fn status(code:i32)->Res<()>{if code==0{Ok(())}else{Err(reason(code))}}
 pub fn availability()->i32{unsafe{mailane_enclave_status()}}
 pub fn enroll(id:&str,key:&[u8;32])->Res<Vec<u8>>{let id=CString::new(id).map_err(err)?;let mut record=vec![0;16384];let mut n=0usize;status(unsafe{mailane_enclave_wrap(id.as_ptr(),key.as_ptr(),record.as_mut_ptr(),record.len(),&mut n)})?;if n==0||n>record.len(){return Err("Invalid biometric record".into());}record.truncate(n);Ok(record)}
 pub fn retrieve(id:&str,record:&[u8])->Res<Zeroizing<[u8;32]>>{if record.is_empty()||record.len()>16384{return Err("Invalid biometric record".into());}let id=CString::new(id).map_err(err)?;let mut key=Zeroizing::new([0;32]);status(unsafe{mailane_enclave_unwrap(id.as_ptr(),record.as_ptr(),record.len(),key.as_mut_ptr())})?;Ok(key)}
 pub fn remove(id:&str)->Res<()>{let id=CString::new(id).map_err(err)?;status(unsafe{mailane_touch_delete(id.as_ptr())})}
 pub fn observe(){unsafe{mailane_lock_observe()}}
 pub fn pending()->bool{unsafe{mailane_lock_pending()!=0}}
 pub fn idle()->f64{unsafe{mailane_idle_seconds()}}
}
#[cfg(test)]mod tests{use super::*;#[test]fn roundtrip_lock_wrong_password_tamper_and_backup(){let dir=std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());fs::create_dir(&dir).unwrap();let path=dir.join("vault");let mut v=Vault::new(path.clone());let pw="long test passphrase";v.create(pw).unwrap();v.put("a",Some("secret-example")).unwrap();v.put("b",Some("other-secret")).unwrap();assert!(!String::from_utf8_lossy(&fs::read(&path).unwrap()).contains("secret-example"));v.lock();assert!(v.get("a").is_err());assert!(v.unlock("incorrect password").is_err());v.unlock(pw).unwrap();assert_eq!(&*v.get("a").unwrap(),"secret-example");v.put("a",None).unwrap();assert!(v.get("a").is_err());let backup=dir.join("backup");v.export(&backup).unwrap();assert!(v.restore(&backup,pw,&["a".into()]).is_err());v.change_password(pw,"new long password").unwrap();v.lock();assert!(v.unlock(pw).is_err());v.unlock("new long password").unwrap();let mut f=read(&path).unwrap();f.contents.cipher[0]^=1;write(&path,&f).unwrap();v.lock();assert!(v.unlock("new long password").is_err());v.restore(&backup,pw,&["b".into()]).unwrap();assert_eq!(&*v.get("b").unwrap(),"other-secret");fs::remove_dir_all(dir).unwrap();}}

#[cfg(test)]
#[test]
fn touch_id_signing_error_is_distinct(){assert!(native::reason(-34018).contains("signing entitlement"));assert!(native::reason(-128).contains("cancelled"));assert!(native::reason(-25291).contains("not configured"));}

#[cfg(test)]
#[test]
fn device_record_export_and_disable_rotate_key_without_hardware(){
 let dir=std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());fs::create_dir(&dir).unwrap();
 let path=dir.join("vault");let backup=dir.join("backup");let mut v=Vault::new(path.clone());let pw="long test master password";
 v.create(pw).unwrap();v.put("account",Some("test-credential")).unwrap();let mut f=read(&path).unwrap();let original=unlock_file(&f,pw).unwrap();
 // Simulated hardware-sealed record; this test exercises storage, not the biometric device.
 f.biometric=Some(vec![1,2,3]);write(&path,&f).unwrap();assert!(v.touch_enabled());v.export(&backup).unwrap();let portable=read(&backup).unwrap();assert!(portable.biometric.is_none()&&!portable.touch);
 assert!(v.disable_touch("incorrect password").is_err());assert!(v.touch_enabled());v.disable_touch(pw).unwrap();let fresh=read(&path).unwrap();assert!(fresh.biometric.is_none());assert_ne!(fresh.id,f.id);assert!(decode(&fresh,original.key.clone()).is_err());v.lock();v.unlock(pw).unwrap();assert_eq!(v.get("account").unwrap().as_str(),"test-credential");
 fs::remove_dir_all(dir).unwrap();
}
#[cfg(test)]
#[test]
fn legacy_header_without_biometric_field_still_unlocks(){
 let f=fresh_file("long test password",&Secrets::default()).unwrap();let mut value=serde_json::to_value(f).unwrap();value.as_object_mut().unwrap().remove("biometric");let parsed:FileData=serde_json::from_value(value).unwrap();assert!(parsed.biometric.is_none());assert!(unlock_file(&parsed,"long test password").is_ok());
}
