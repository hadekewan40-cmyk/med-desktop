//! Numbers set aside for this computer by the hospital (migration 8400): file numbers ("mrn") and receipt numbers ("receipt") it can
//! hand out without the internet, already the real ones. Each number is taken once, in order, inside one transaction; the hospital
//! checks again when the record arrives and gives the next number of its own if this one is not free any more.

use super::*;

pub(crate) const NUMBERS_SCHEMA: &str = r#"
create table if not exists number_blocks (
  block   text primary key,
  name    text not null check (name in ('mrn', 'receipt')),
  first_n integer not null,
  last_n  integer not null,
  next_n  integer not null,
  got_at  integer not null
);
"#;

/// A number taken for one record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Taken {
    pub block: String,
    pub n: i64,
}

impl Store {
    /// Keeps a block the hospital gave (a block already known is left as it is, with what was taken from it).
    pub fn add_number_block(&self, name: &str, block: &str, first: i64, last: i64, now_ms: i64) -> Result<()> {
        if !(name == "mrn" || name == "receipt") || uuid::Uuid::parse_str(block).is_err() || first <= 0 || last < first {
            return Err(StoreError::Invalid("number block"));
        }
        self.db.execute(
            "insert into number_blocks (block, name, first_n, last_n, next_n, got_at) values (?1,?2,?3,?4,?3,?5) on conflict (block) do nothing",
            params![block, name, first, last, now_ms],
        )?;
        Ok(())
    }

    /// Takes the next free number of `name` (oldest block first), or None when every block is used up.
    pub fn take_number(&mut self, name: &str) -> Result<Option<Taken>> {
        let tx = self.db.transaction()?;
        let row: Option<(String, i64)> = tx
            .query_row("select block, next_n from number_blocks where name = ?1 and next_n <= last_n order by got_at, first_n limit 1", [name], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let Some((block, n)) = row else { return Ok(None) };
        tx.execute("update number_blocks set next_n = next_n + 1 where block = ?1", [&block])?;
        tx.commit()?;
        Ok(Some(Taken { block, n }))
    }

    /// What the hospital is told with each copy: the next number of the latest block per name ("mrn=12;receipt=0"; 0 = none).
    pub fn numbers_header(&self) -> Result<String> {
        let mut parts = Vec::new();
        for name in ["mrn", "receipt"] {
            let next: Option<i64> = self.db
                .query_row("select next_n from number_blocks where name = ?1 order by got_at desc, first_n desc limit 1", [name], |r| r.get(0))
                .optional()?;
            parts.push(format!("{name}={}", next.unwrap_or(0)));
        }
        Ok(parts.join(";"))
    }

    /// How many numbers of `name` are still free on this computer.
    pub fn numbers_left(&self, name: &str) -> Result<i64> {
        Ok(self.db.query_row("select coalesce(sum(last_n - next_n + 1), 0) from number_blocks where name = ?1 and next_n <= last_n", [name], |r| r.get(0))?)
    }

    /// A computer linked anew (or to another hospital) starts without blocks.
    pub fn forget_numbers(&self) -> Result<()> {
        self.db.execute("delete from number_blocks", [])?;
        Ok(())
    }
}
