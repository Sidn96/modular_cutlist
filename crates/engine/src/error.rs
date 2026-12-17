use serde::{Deserialize, Serialize};

/// A rejected input or impossible result, tied to the input field that caused it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ValidationError {
    pub field: String,
    pub message: String,
}

impl ValidationError {
    pub fn new(field: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            field: field.into(),
            message: message.into(),
        }
    }
}

pub type EngineResult<T> = Result<T, Vec<ValidationError>>;

/// JSON shape shared with TypeScript: `{ ok: true, value }` or `{ ok: false, errors }`.
#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Envelope<T: Serialize> {
    Ok {
        ok: bool,
        value: T,
    },
    Err {
        ok: bool,
        errors: Vec<ValidationError>,
    },
}

impl<T: Serialize> From<EngineResult<T>> for Envelope<T> {
    fn from(r: EngineResult<T>) -> Self {
        match r {
            Ok(value) => Envelope::Ok { ok: true, value },
            Err(errors) => Envelope::Err { ok: false, errors },
        }
    }
}
