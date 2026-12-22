//! `PARAM.SFO`: the small table where PlayStation games keep their name.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

use super::files::read_limited;

const MAX_BYTES: u64 = 64 * 1024;
const MAGIC: &[u8] = b"\0PSF";
const PBP_MAGIC: &[u8] = b"\0PBP";
const HEADER_BYTES: usize = 20;
const ENTRY_BYTES: usize = 16;
const MAX_ENTRIES: usize = 256;

#[derive(Debug, PartialEq, Eq)]
pub struct GameInfo {
    pub title: String,
    /// "DG" for discs, "HG" for downloaded games, "GD" for updates…
    pub category: String,
}

pub fn read_file(path: &Path) -> Option<GameInfo> {
    parse(&read_limited(path, MAX_BYTES).ok()?)
}

/// A PSP game packs the same table at the start of its single file. Only that part is read.
pub fn read_pbp(path: &Path) -> Option<GameInfo> {
    parse(&read_pbp_table(path).ok()?)
}

fn read_pbp_table(path: &Path) -> io::Result<Vec<u8>> {
    let mut file = File::open(path)?;
    let mut header = [0; 16];
    file.read_exact(&mut header)?;
    let (Some(start), Some(end)) = (number(&header, 8), number(&header, 12)) else {
        return Err(io::ErrorKind::InvalidData.into());
    };
    let length = end.saturating_sub(start) as u64;
    if !header.starts_with(PBP_MAGIC) || length > MAX_BYTES {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut table = Vec::new();
    file.seek(SeekFrom::Start(start as u64))?;
    file.take(length).read_to_end(&mut table)?;
    Ok(table)
}

fn number(bytes: &[u8], at: usize) -> Option<usize> {
    let bytes = bytes.get(at..at.checked_add(4)?)?;
    usize::try_from(u32::from_le_bytes(bytes.try_into().ok()?)).ok()
}

fn short(bytes: &[u8], at: usize) -> Option<usize> {
    let bytes = bytes.get(at..at.checked_add(2)?)?;
    Some(usize::from(u16::from_le_bytes(bytes.try_into().ok()?)))
}

fn text(bytes: &[u8]) -> Option<String> {
    let end = bytes.iter().position(|byte| *byte == 0).unwrap_or(bytes.len());
    Some(
        std::str::from_utf8(&bytes[..end])
            .ok()?
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" "),
    )
}

/// Every offset comes from the file, so none is trusted.
fn parse(bytes: &[u8]) -> Option<GameInfo> {
    if !bytes.starts_with(MAGIC) {
        return None;
    }
    let (keys, values, count) = (number(bytes, 8)?, number(bytes, 12)?, number(bytes, 16)?);
    let (mut title, mut category) = (None, None);
    for index in 0..count.min(MAX_ENTRIES) {
        let entry = HEADER_BYTES + index * ENTRY_BYTES;
        let key = text(bytes.get(keys.checked_add(short(bytes, entry)?)?..)?)?;
        let field = match key.as_str() {
            "TITLE" => &mut title,
            "CATEGORY" => &mut category,
            _ => continue,
        };
        let start = values.checked_add(number(bytes, entry + 12)?)?;
        *field = text(bytes.get(start..start.checked_add(number(bytes, entry + 4)?)?)?);
    }
    Some(GameInfo {
        title: title.filter(|title| !title.is_empty())?,
        category: category.unwrap_or_default(),
    })
}

#[cfg(test)]
pub mod tests {
    use std::fs;

    use super::*;

    pub fn build(fields: &[(&str, &str)]) -> Vec<u8> {
        let (mut index, mut keys, mut values) = (Vec::new(), Vec::new(), Vec::new());
        for (key, value) in fields {
            index.extend((keys.len() as u16).to_le_bytes());
            index.extend(0x0204u16.to_le_bytes());
            index.extend((value.len() as u32 + 1).to_le_bytes());
            index.extend((value.len() as u32 + 1).to_le_bytes());
            index.extend((values.len() as u32).to_le_bytes());
            keys.extend(key.bytes().chain([0]));
            values.extend(value.bytes().chain([0]));
        }
        let keys_at = HEADER_BYTES + index.len();
        let mut table = MAGIC.to_vec();
        table.extend(0x0101u32.to_le_bytes());
        table.extend((keys_at as u32).to_le_bytes());
        table.extend(((keys_at + keys.len()) as u32).to_le_bytes());
        table.extend((fields.len() as u32).to_le_bytes());
        table.extend(index);
        table.extend(keys);
        table.extend(values);
        table
    }

    pub fn build_pbp(table: &[u8]) -> Vec<u8> {
        let mut file = PBP_MAGIC.to_vec();
        file.extend(0x10000u32.to_le_bytes());
        file.extend(40u32.to_le_bytes());
        file.extend((40 + table.len() as u32).to_le_bytes());
        file.resize(40, 0);
        file.extend(table);
        file.extend([7; 1000]);
        file
    }

    #[test]
    fn finds_the_title_among_other_fields() {
        let table = build(&[
            ("APP_VER", "01.00"),
            ("CATEGORY", "DG"),
            ("TITLE", "Demon's\nSouls™"),
            ("TITLE_ID", "BLES00932"),
        ]);
        assert_eq!(
            parse(&table),
            Some(GameInfo {
                title: "Demon's Souls™".into(),
                category: "DG".into()
            })
        );
        assert_eq!(parse(&build(&[("CATEGORY", "DG")])), None);
        assert_eq!(parse(&build(&[("TITLE", "")])), None);
    }

    #[test]
    fn survives_a_file_damaged_anywhere() {
        let table = build(&[("CATEGORY", "DG"), ("TITLE", "Demon's Souls")]);
        for length in 0..table.len() {
            let _ = parse(&table[..length]);
        }
        for at in 0..table.len() {
            for byte in [0, 1, 0x7f, 0xff] {
                let mut damaged = table.clone();
                damaged[at] = byte;
                let _ = parse(&damaged);
            }
        }
    }

    #[test]
    fn reads_only_the_start_of_a_psp_game() {
        let folder = tempfile::tempdir().unwrap();
        let file = folder.path().join("EBOOT.PBP");
        fs::write(&file, build_pbp(&build(&[("TITLE", "Patapon")]))).unwrap();
        assert_eq!(read_pbp(&file).unwrap().title, "Patapon");
        fs::write(&file, b"\0PBP").unwrap();
        assert_eq!(read_pbp(&file), None);
        let mut endless = build_pbp(&[]);
        endless[12..16].copy_from_slice(&u32::MAX.to_le_bytes());
        fs::write(&file, endless).unwrap();
        assert_eq!(read_pbp(&file), None);
    }
}
