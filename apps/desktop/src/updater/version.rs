use std::cmp::Ordering;

/// Parsed semantic version supporting optional `v` prefix and `-prerelease` suffix.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Version {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub prerelease: Option<String>,
}

impl Version {
    pub fn parse(text: &str) -> Option<Version> {
        let trimmed = text.trim();
        let trimmed = trimmed.strip_prefix('v').unwrap_or(trimmed);
        let (core, prerelease) = match trimmed.split_once('-') {
            Some((core, pre)) if !pre.is_empty() => (core, Some(pre.to_owned())),
            Some(_) => return None,
            None => (trimmed, None),
        };
        let parts: Vec<&str> = core.split('.').collect();
        if !(2..=3).contains(&parts.len()) {
            return None;
        }
        let major = parts[0].parse().ok()?;
        let minor = parts[1].parse().ok()?;
        let patch = parts.get(2).map_or(Ok(0), |part| part.parse()).ok()?;
        Some(Version { major, minor, patch, prerelease })
    }
}

impl Ord for Version {
    fn cmp(&self, other: &Self) -> Ordering {
        (self.major, self.minor, self.patch).cmp(&(other.major, other.minor, other.patch)).then_with(|| {
            // Stable releases sort higher than prereleases of the same core version.
            match (&self.prerelease, &other.prerelease) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) => a.cmp(b),
            }
        })
    }
}

impl PartialOrd for Version {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_semver_and_prerelease_versions() {
        assert!(Version::parse("0.3.0") > Version::parse("0.2.0"));
        assert!(Version::parse("v1.0.0") > Version::parse("0.9.9"));
        assert_eq!(Version::parse("0.2.0"), Version::parse("v0.2.0"));
        assert!(Version::parse("0.4.0") > Version::parse("0.4.0-rc.1"));
        assert!(Version::parse("0.4.0-rc.2") > Version::parse("0.4.0-rc.1"));
        assert!(Version::parse("0.4.0-rc.1") > Version::parse("0.3.0"));
        assert!(Version::parse("1.2.3.4").is_none());
        assert!(Version::parse("1.2.3-").is_none());
        assert!(Version::parse("not-a-version").is_none());
    }
}
