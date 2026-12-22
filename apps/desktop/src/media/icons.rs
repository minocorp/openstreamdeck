use std::{collections::BTreeMap, sync::LazyLock};

static ICONS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../assets/phosphor-fill.json")).expect("bundled icons are valid JSON")
});

pub fn all() -> &'static BTreeMap<String, String> {
    &ICONS
}

pub fn contains(name: &str) -> bool {
    ICONS.contains_key(name)
}

pub fn svg(name: &str, color: u32) -> Option<String> {
    ICONS.get(name).map(|body| {
        format!(r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="#{color:06X}">{body}</svg>"##)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundles_the_phosphor_fill_set() {
        assert_eq!(all().len(), 1512);
        assert!(contains("camera") && contains("play") && contains("music-notes") && contains("slack-logo"));
        assert!(svg("camera", 0xFFFFFF).unwrap().contains(r##"fill="#FFFFFF""##));
        assert!(svg("missing", 0).is_none());
    }
}
