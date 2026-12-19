use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Default,
    Update,
    Uninstall,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CliArgs {
    pub update: bool,
    pub uninstall: bool,
    pub silent: bool,
    pub wait_pid: Option<u32>,
    pub package: Option<PathBuf>,
    pub launch: bool,
    pub keep_data: bool,
    pub delete_data: bool,
    pub relocated: bool,
    pub cleanup_dir: Option<PathBuf>,
}

impl CliArgs {
    pub fn parse<I>(args: I) -> Self
    where
        I: IntoIterator<Item = String>,
    {
        let mut parsed = Self::default();
        let mut iter = args.into_iter();
        while let Some(arg) = iter.next() {
            match arg.as_str() {
                "--update" => parsed.update = true,
                "--uninstall" => parsed.uninstall = true,
                "--silent" => parsed.silent = true,
                "--launch" => parsed.launch = true,
                "--keep-data" => {
                    parsed.keep_data = true;
                    parsed.delete_data = false;
                }
                "--delete-data" => parsed.delete_data = true,
                "--wait-pid" => {
                    if let Some(value) = iter.next() {
                        if let Ok(pid) = value.parse::<u32>() {
                            parsed.wait_pid = Some(pid);
                        }
                    }
                }
                "--package" => {
                    if let Some(value) = iter.next() {
                        parsed.package = Some(PathBuf::from(value));
                    }
                }
                "--relocated" => parsed.relocated = true,
                "--cleanup-dir" => {
                    if let Some(value) = iter.next() {
                        parsed.cleanup_dir = Some(PathBuf::from(value));
                    }
                }
                other => {
                    if let Some(value) = other.strip_prefix("--wait-pid=") {
                        if let Ok(pid) = value.parse::<u32>() {
                            parsed.wait_pid = Some(pid);
                        }
                    } else if let Some(value) = other.strip_prefix("--package=") {
                        parsed.package = Some(PathBuf::from(value));
                    }
                }
            }
        }
        parsed
    }

    pub fn mode(&self) -> Mode {
        if self.uninstall {
            Mode::Uninstall
        } else if self.update {
            Mode::Update
        } else {
            Mode::Default
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_update_flags() {
        let args = CliArgs::parse(
            [
                "--update",
                "--wait-pid",
                "1234",
                "--package",
                "C:\\tmp\\pkg.tar.zst",
                "--launch",
                "--silent",
            ]
            .iter()
            .map(|s| s.to_string()),
        );
        assert!(args.update);
        assert!(!args.uninstall);
        assert!(args.silent);
        assert!(args.launch);
        assert_eq!(args.wait_pid, Some(1234));
        assert_eq!(args.package, Some(PathBuf::from("C:\\tmp\\pkg.tar.zst")));
        assert_eq!(args.mode(), Mode::Update);
    }

    #[test]
    fn parses_uninstall_and_defaults() {
        let args = CliArgs::parse(["--uninstall", "--keep-data"].iter().map(|s| s.to_string()));
        assert_eq!(args.mode(), Mode::Uninstall);
        assert!(args.keep_data);
        assert!(!args.delete_data);

        let args = CliArgs::parse(["--wait-pid=99", "--package=/tmp/a"].iter().map(|s| s.to_string()));
        assert_eq!(args.wait_pid, Some(99));
        assert_eq!(args.package, Some(PathBuf::from("/tmp/a")));
        assert_eq!(args.mode(), Mode::Default);
    }
}
