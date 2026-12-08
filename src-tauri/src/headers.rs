//! Decode each encoded word independently, including adjacent words without whitespace.
use base64::{
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD},
    Engine as _,
};
use mailparse::{MailHeader, MailHeaderMap};

pub const VERSION: u64 = 2;

fn decode_word(word: &str) -> Option<String> {
    let mut parts = word.strip_prefix("=?")?.strip_suffix("?=")?.splitn(3, '?');
    let charset = parts.next()?;
    let encoding = parts.next()?;
    let payload = parts.next()?;
    if charset.is_empty()
        || charset.len() > 80
        || !charset
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'*'))
        || !matches!(encoding, "q" | "Q" | "b" | "B")
        || payload.contains(['?', '\r', '\n'])
    {
        return None;
    }
    if charset.eq_ignore_ascii_case("utf-8") || charset.eq_ignore_ascii_case("utf8") {
        let bytes = if encoding.eq_ignore_ascii_case("b") {
            STANDARD
                .decode(payload)
                .or_else(|_| STANDARD_NO_PAD.decode(payload))
                .ok()?
        } else if encoding.eq_ignore_ascii_case("q") {
            let mut out = Vec::new();
            let mut bytes = payload.as_bytes().iter().copied();
            while let Some(b) = bytes.next() {
                match b {
                    b'_' => out.push(b' '),
                    b'=' => {
                        let hi = (bytes.next()? as char).to_digit(16)?;
                        let lo = (bytes.next()? as char).to_digit(16)?;
                        out.push((hi * 16 + lo) as u8);
                    }
                    _ => out.push(b),
                }
            }
            out
        } else {
            return None;
        };
        return String::from_utf8(bytes).ok();
    }
    let raw = format!("Subject: {word}\r\n\r\n");
    let (headers, _) = mailparse::parse_headers(raw.as_bytes()).ok()?;
    let decoded = headers.get_first_value("Subject")?;
    (decoded != word).then_some(decoded)
}

fn decode_words(input: &str) -> String {
    let mut out = String::new();
    let mut rest = input;
    let mut previous_word = false;
    while let Some(start) = rest.find("=?") {
        let prefix = &rest[..start];
        let candidate = &rest[start..];
        // Bound each malformed-word scan, and never slice a UTF-8 character.
        let mut limit = candidate.len().min(4096);
        while !candidate.is_char_boundary(limit) {
            limit -= 1;
        }
        let scan = &candidate[..limit];
        // Skip the charset and encoding separators before looking for the terminator.
        let end = scan[2..].find('?').and_then(|i| {
            let encoding = i + 3;
            scan[encoding..].find('?').and_then(|j| {
                let payload = encoding + j + 1;
                scan[payload..].find("?=").map(|k| payload + k + 2)
            })
        });
        if let Some((end, decoded)) = end.and_then(|n| decode_word(&candidate[..n]).map(|s| (n, s)))
        {
            if !(previous_word && prefix.chars().all(char::is_whitespace)) {
                out.push_str(prefix);
            }
            out.push_str(&decoded);
            rest = &candidate[end..];
            previous_word = true;
        } else {
            out.push_str(prefix);
            out.push_str("=?");
            rest = &candidate[2..];
            previous_word = false;
        }
    }
    out.push_str(rest);
    out
}

pub fn subject(headers: &[MailHeader<'_>]) -> String {
    let Some(header) = headers
        .iter()
        .find(|h| h.get_key_ref().eq_ignore_ascii_case("Subject"))
    else {
        return "(No Subject)".into();
    };
    let normal = header.get_value();
    let decoded = match std::str::from_utf8(header.get_value_raw()) {
        Ok(raw) if raw.contains("=?") => {
            let unfolded = raw.replace("\r\n", "\n");
            let recovered = decode_words(&unfolded);
            if recovered.contains("=?") && !normal.contains("=?") && !normal.contains("?utf-8?") {
                normal
            } else {
                recovered
            }
        }
        _ => normal,
    };
    decoded
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect::<String>()
        .trim()
        .to_owned()
}

// Strict, bounded RFC Message-ID extraction used only for linking cached headers.
fn ids(value: &str) -> Vec<String> {
    let mut result = Vec::new();
    let mut rest = value;
    while let Some(start) = rest.find('<') {
        let after = &rest[start + 1..];
        let Some(end) = after.find('>') else {
            break;
        };
        let inner = &after[..end];
        if let Some(nested) = inner.rfind('<') {
            rest = &after[nested..];
            continue;
        }
        if inner.len() <= 998
            && inner.contains('@')
            && !inner.chars().any(|c| c.is_whitespace() || c.is_control())
        {
            result.push(format!("<{inner}>"));
            if result.len() >= 256 {
                break;
            }
        }
        rest = &after[end + 1..];
    }
    result
}

// Traverse exact reply links, not subjects. Only return connected rows to the UI.
pub fn related_indices(rows: &[&serde_json::Value], seeds: &[String]) -> Vec<usize> {
    use std::collections::{HashMap, HashSet, VecDeque};
    let mut links = HashMap::<String, Vec<usize>>::new();
    let row_ids: Vec<Vec<String>> = rows
        .iter()
        .enumerate()
        .map(|(i, r)| {
            let mut keys = ids(r["messageId"].as_str().unwrap_or_default());
            keys.truncate(1);
            for field in ["references", "inReplyTo"] {
                keys.extend(ids(r[field].as_str().unwrap_or_default()));
            }
            keys.sort();
            keys.dedup();
            for key in &keys {
                links.entry(key.clone()).or_default().push(i);
            }
            keys
        })
        .collect();
    let mut queue: VecDeque<String> = seeds.iter().flat_map(|s| ids(s)).collect();
    let mut seen_ids = HashSet::new();
    let mut seen_rows = HashSet::new();
    while let Some(key) = queue.pop_front() {
        if !seen_ids.insert(key.clone()) {
            continue;
        }
        if let Some(indices) = links.get(&key) {
            for &i in indices {
                if seen_rows.insert(i) {
                    queue.extend(row_ids[i].iter().cloned());
                }
            }
        }
    }
    let mut matches: Vec<_> = seen_rows.into_iter().collect();
    matches.sort_unstable();
    matches
}

#[cfg(test)]
mod tests {
    use super::*;
    fn parse(raw: &str) -> String {
        subject(&mailparse::parse_headers(raw.as_bytes()).unwrap().0)
    }
    #[test]
    fn adjacent_and_folded_utf8_words() {
        assert_eq!(
            parse(
                "Subject: RE:=?utf-8?q?=D8=B3=D9=84=D8=A7=D9=85?==?UTF-8?B?2K/ZhtuM2Kc=?=\r\n\r\n"
            ),
            "RE:سلامدنیا"
        );
        assert_eq!(parse("Subject: RE: =?UTF-8?Q?=D8=B3=D9=84=D8=A7=D9=85?=\r\n\t=?utf-8?q?_=D8=AF=D9=86=DB=8C=D8=A7?=\r\n\r\n"), "RE: سلام دنیا");
    }
    #[test]
    fn cached_links_are_transitive_and_ignore_subject() {
        use serde_json::json;
        let a = json!({"messageId":"<a@x>","subject":"Report"});
        let b = json!({"messageId":"<b@x>","inReplyTo":"<a@x>"});
        let c = json!({"references":"<b@x> <missing@x>"});
        let d = json!({"messageId":"<d@x>","subject":"Report"});
        assert_eq!(
            related_indices(&[&a, &b, &c, &d], &["<a@x>".into()]),
            vec![0, 1, 2]
        );
        assert_eq!(related_indices(&[&a, &b, &c, &d], &[]), Vec::<usize>::new());
    }
    #[test]
    fn plain_and_invalid_input() {
        assert_eq!(
            parse("Subject: RE: Plain English\r\n\r\n"),
            "RE: Plain English"
        );
        assert_eq!(
            decode_words("text =?utf-8?Q?bad=ZZ?="),
            "text =?utf-8?Q?bad=ZZ?="
        );
        assert_eq!(
            decode_words("=?utf-8?Q?hello_world?= / IVR"),
            "hello world / IVR"
        );
    }
}
