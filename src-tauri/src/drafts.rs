use super::{database, err, text, Res};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::path::Path;

pub(crate) fn schema(db: &Connection) -> Res<()> {
    db.execute_batch("PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS drafts (id TEXT PRIMARY KEY, account TEXT NOT NULL, updated TEXT NOT NULL, data TEXT NOT NULL); CREATE INDEX IF NOT EXISTS drafts_account ON drafts(account,updated);").map_err(err)
}
pub(crate) struct DraftStore(Connection);
impl DraftStore {
    pub(crate) fn open(path: &Path, key: &database::DatabaseKey, create: bool) -> Res<Self> {
        let db = database::open(path, key, create)?;
        schema(&db)?;
        Ok(Self(db))
    }
    pub(crate) fn request(&mut self, op: &str, v: Value) -> Res<Value> {
        let account = text(&v, "accountId");
        if account.is_empty() || account.len() > 128 || account.chars().any(char::is_control) {
            return Err("Invalid draft account".into());
        }
        if op == "draftList" {
            let mut stmt=self.0.prepare("SELECT id, updated, json_extract(data,'$.to'), json_extract(data,'$.subject'), json_extract(data,'$.preview'), json_extract(data,'$.deliveryPending') FROM drafts WHERE account=?1 ORDER BY updated DESC,id DESC").map_err(err)?;
            let rows=stmt.query_map([account],|row|Ok(json!({"draftId":row.get::<_,String>(0)?,"date":row.get::<_,String>(1)?,"to":row.get::<_,Option<String>>(2)?.unwrap_or_default(),"subject":row.get::<_,Option<String>>(3)?.unwrap_or_default(),"preview":row.get::<_,Option<String>>(4)?.unwrap_or_default(),"deliveryPending":row.get::<_,Option<bool>>(5)?.unwrap_or(false)}))).map_err(err)?;
            return Ok(Value::Array(
                rows.collect::<Result<Vec<_>, _>>().map_err(err)?,
            ));
        }
        let id = text(&v, "draftId");
        if uuid::Uuid::parse_str(id).is_err() {
            return Err("Invalid draft ID".into());
        }
        match op {
            "draftSave" => {
                if !matches!(text(&v, "mode"), "new" | "reply" | "replyAll" | "forward")
                    || !v["html"].is_string()
                    || !v["files"].is_array()
                {
                    return Err("Invalid draft content".into());
                }
                let raw = serde_json::to_string(&v).map_err(err)?;
                if raw.len() > 22_000_000 {
                    return Err(
                        "Draft is too large to save. Remove some attachments or images.".into(),
                    );
                }
                // A draft keeps its stable ID even when its From account changes.
                self.0.execute("INSERT INTO drafts(id,account,updated,data) VALUES(?1,?2,strftime('%Y-%m-%dT%H:%M:%fZ','now'),?3) ON CONFLICT(id) DO UPDATE SET account=excluded.account,updated=excluded.updated,data=excluded.data",params![id,account,raw]).map_err(err)?;
                Ok(json!(true))
            }
            "draftGet" => {
                let raw: Option<String> = self
                    .0
                    .query_row(
                        "SELECT data FROM drafts WHERE id=?1 AND account=?2",
                        params![id, account],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(err)?;
                serde_json::from_str(&raw.ok_or("Draft no longer exists")?).map_err(err)
            }
            "draftDelete" => {
                self.0
                    .execute(
                        "DELETE FROM drafts WHERE id=?1 AND account=?2",
                        params![id, account],
                    )
                    .map_err(err)?;
                Ok(json!(true))
            }
            _ => Err("Unknown draft operation".into()),
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn drafts_persist_move_and_delete() {
        let path =
            std::env::temp_dir().join(format!("mailane-draft-{}.sqlite", uuid::Uuid::new_v4()));
        let key = database::random_key().unwrap();
        let id = uuid::Uuid::new_v4().to_string();
        let mut draft = json!({"draftId":id,"accountId":"a","mode":"replyAll","to":"a@example.invalid","bcc":"private@example.invalid","subject":"سلام","html":"<b>سلام</b>","files":[{"name":"a.txt","data":"YQ=="}]});
        {
            let mut db = DraftStore::open(&path, &key, true).unwrap();
            db.request("draftSave", draft.clone()).unwrap();
        }
        {
            let mut db = DraftStore::open(&path, &key, false).unwrap();
            assert_eq!(
                db.request("draftGet", json!({"draftId":id,"accountId":"a"}))
                    .unwrap(),
                draft
            );
            let l = db.request("draftList", json!({"accountId":"a"})).unwrap();
            assert_eq!(l[0]["subject"], "سلام");
            assert!(l[0].get("files").is_none());
            draft["accountId"] = json!("b");
            db.request("draftSave", draft).unwrap();
            assert_eq!(
                db.request("draftList", json!({"accountId":"a"})).unwrap(),
                json!([])
            );
            db.request("draftDelete", json!({"draftId":id,"accountId":"b"}))
                .unwrap();
            assert_eq!(
                db.request("draftList", json!({"accountId":"b"})).unwrap(),
                json!([])
            );
        }
        std::fs::remove_file(path).unwrap();
    }
}
