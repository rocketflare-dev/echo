//! May this app and this server work together? The rule is `compatVerdict`'s in
//! `src/contracts/client-api.ts`; both are tested on `tests/versions.json`.
use serde::Deserialize;

#[derive(Debug, Deserialize)]
pub struct Compat {
    pub server: String,
    pub minimum: String,
}

#[derive(Debug, PartialEq)]
pub enum Verdict {
    /// Also when the server is newer: the updater says so, if there is one.
    Fine,
    Required,
    ServerBehind,
}

type Version = (u64, u64, u64);

fn parse(text: &str) -> Option<Version> {
    let mut parts = text.split('.').map(|part| part.parse().ok());
    let version = (parts.next()??, parts.next()??, parts.next()??);
    parts.next().is_none().then_some(version)
}

/// An answer that cannot be read stops nobody.
pub fn verdict(client: &str, compat: &Compat) -> Verdict {
    let (Some(client), Some(server), Some(minimum)) =
        (parse(client), parse(&compat.server), parse(&compat.minimum))
    else {
        return Verdict::Fine;
    };
    if client < minimum || client.0 + 1 < server.0 {
        Verdict::Required
    } else if client.0 > server.0 {
        Verdict::ServerBehind
    } else {
        Verdict::Fine
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agrees_with_the_contract() {
        let cases: Vec<(String, String, String, String)> =
            serde_json::from_str(include_str!("../../tests/versions.json")).unwrap();
        for (client, server, minimum, expected) in cases {
            let expected = match expected.as_str() {
                "required" => Verdict::Required,
                "server-behind" => Verdict::ServerBehind,
                _ => Verdict::Fine,
            };
            let said = verdict(&client, &Compat { server, minimum });
            assert_eq!(said, expected, "client {client}");
        }
    }

    #[test]
    fn nonsense_stops_nobody() {
        let compat = Compat {
            server: "new".into(),
            minimum: "9.0.0".into(),
        };
        assert_eq!(verdict("1.0.0", &compat), Verdict::Fine);
    }
}
