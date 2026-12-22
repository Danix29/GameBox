//! The text format of Valve: `"key" "value"` pairs and `"key" { … }` blocks.

const MAX_DEPTH: usize = 16;

#[derive(Debug, PartialEq, Eq)]
pub enum Value {
    Text(String),
    Block(Block),
}

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Block(Vec<(String, Value)>);

impl Block {
    /// Steam has changed the case of some keys over the years.
    fn get(&self, key: &str) -> Option<&Value> {
        self.0
            .iter()
            .find(|(name, _)| name.eq_ignore_ascii_case(key))
            .map(|(_, value)| value)
    }

    pub fn text(&self, key: &str) -> Option<&str> {
        match self.get(key)? {
            Value::Text(text) => Some(text),
            Value::Block(_) => None,
        }
    }

    pub fn block(&self, key: &str) -> Option<&Block> {
        match self.get(key)? {
            Value::Block(block) => Some(block),
            Value::Text(_) => None,
        }
    }

    pub fn entries(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.0.iter().map(|(key, value)| (key.as_str(), value))
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Token {
    Text(String),
    Open,
    Close,
}

/// `None` when the text is cut short or is something else.
pub fn parse(input: &str) -> Option<Block> {
    let tokens = tokenize(input)?;
    let mut tokens = tokens.into_iter();
    // Each open block waits here for its end, so a deep file cannot exhaust the stack.
    let mut open: Vec<(String, Block)> = Vec::new();
    let mut current = Block::default();
    loop {
        match tokens.next() {
            None => return open.is_empty().then_some(current),
            Some(Token::Open) => return None,
            Some(Token::Close) => {
                let (key, parent) = open.pop()?;
                let finished = std::mem::replace(&mut current, parent);
                current.0.push((key, Value::Block(finished)));
            }
            Some(Token::Text(key)) => match tokens.next()? {
                Token::Text(value) => current.0.push((key, Value::Text(value))),
                Token::Open if open.len() < MAX_DEPTH => open.push((key, std::mem::take(&mut current))),
                Token::Open | Token::Close => return None,
            },
        }
    }
}

fn tokenize(input: &str) -> Option<Vec<Token>> {
    let mut tokens = Vec::new();
    let mut chars = input.chars().peekable();
    while let Some(char) = chars.next() {
        match char {
            '{' => tokens.push(Token::Open),
            '}' => tokens.push(Token::Close),
            '"' => {
                let mut text = String::new();
                loop {
                    match chars.next()? {
                        '"' => break,
                        '\\' => text.push(match chars.next()? {
                            'n' => '\n',
                            't' => '\t',
                            escaped => escaped,
                        }),
                        other => text.push(other),
                    }
                }
                tokens.push(Token::Text(text));
            }
            '/' if chars.peek() == Some(&'/') => {
                chars.by_ref().find(|char| *char == '\n');
            }
            space if space.is_whitespace() => {}
            _ => return None,
        }
    }
    Some(tokens)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_nested_blocks_escapes_and_comments() {
        let block = parse(
            "// Steam\n\"LibraryFolders\"\n{\n\t\"0\"\n\t{\n\t\t\"Path\"\t\t\"C:\\\\Juegos \\\"SSD\\\"\"\n\t}\n\t\"empty\" {}\n}\n",
        )
        .unwrap();
        let folders = block.block("libraryfolders").unwrap();
        assert_eq!(
            folders.block("0").unwrap().text("path"),
            Some("C:\\Juegos \"SSD\"")
        );
        assert_eq!(folders.block("empty"), Some(&Block::default()));
        assert_eq!(folders.text("0"), None);
        assert_eq!(folders.block("missing"), None);
        assert_eq!(folders.entries().count(), 2);
    }

    #[test]
    fn refuses_broken_texts() {
        for text in [
            "\"a\"",
            "\"a\" {",
            "}",
            "{",
            "\"a",
            "\"a\\",
            "\"a\" }",
            "{\"a\":1}",
            "\"a\" {}}",
        ] {
            assert_eq!(parse(text), None, "{text}");
        }
        assert_eq!(parse(""), Some(Block::default()));
    }

    #[test]
    fn refuses_endless_nesting() {
        assert_eq!(parse(&"\"a\"{".repeat(100_000)), None);
        let deep = format!("{}{}", "\"a\"{".repeat(100), "}".repeat(100));
        assert_eq!(parse(&deep), None);
    }
}
