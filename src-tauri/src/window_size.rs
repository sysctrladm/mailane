//! Persist normal client dimensions and window mode, never the screen position.
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    os::unix::fs::OpenOptionsExt,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, LogicalSize, Manager, WebviewWindow};

const MIN_WIDTH: u32 = 640;
const MIN_HEIGHT: u32 = 560;
const MAX_DIMENSION: u32 = 16384;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
struct Dimensions {
    width: u32,
    height: u32,
}

impl Dimensions {
    fn valid(self) -> bool {
        (MIN_WIDTH..=MAX_DIMENSION).contains(&self.width)
            && (MIN_HEIGHT..=MAX_DIMENSION).contains(&self.height)
    }

    fn fit(self, width: u32, height: u32) -> Self {
        Self {
            width: self.width.min(width.max(MIN_WIDTH)),
            height: self.height.min(height.max(MIN_HEIGHT)),
        }
    }
}

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum WindowMode {
    #[default]
    Normal,
    Maximized,
    Fullscreen,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
struct Geometry {
    #[serde(flatten)]
    size: Dimensions,
    #[serde(default)]
    mode: WindowMode,
}

impl Default for Geometry {
    fn default() -> Self {
        Self {
            size: Dimensions {
                width: 1190,
                height: 820,
            },
            mode: WindowMode::Normal,
        }
    }
}

pub(crate) struct WindowSize {
    path: PathBuf,
    last: Option<Geometry>,
    written: Option<Geometry>,
    last_write: Option<Instant>,
}

impl WindowSize {
    pub(crate) fn load(path: PathBuf) -> Self {
        let last = fs::read(&path)
            .ok()
            .filter(|data| data.len() <= 1024)
            .and_then(|data| serde_json::from_slice::<Geometry>(&data).ok())
            .filter(|geometry| geometry.size.valid());
        Self {
            path,
            last,
            written: last,
            last_write: None,
        }
    }

    pub(crate) fn restore(&self, window: &WebviewWindow) {
        let Some(geometry) = self.last else {
            return;
        };
        let mut size = geometry.size;
        if let Some(monitor) = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten())
        {
            let area = monitor
                .work_area()
                .size
                .to_logical::<u32>(monitor.scale_factor());
            // Reserve room for the native title bar and a small screen margin.
            size = size.fit(
                area.width.saturating_sub(16),
                area.height.saturating_sub(48),
            );
        }
        let _ = window.set_size(LogicalSize::new(size.width, size.height));
        let result = match geometry.mode {
            WindowMode::Normal => Ok(()),
            WindowMode::Maximized => window.maximize(),
            WindowMode::Fullscreen => window.set_fullscreen(true),
        };
        if let Err(error) = result {
            eprintln!("Could not restore main window mode: {error}");
        }
    }

    fn capture(&mut self, window: &WebviewWindow) {
        let (Ok(fullscreen), Ok(maximized), Ok(minimized)) = (
            window.is_fullscreen(),
            window.is_maximized(),
            window.is_minimized(),
        ) else {
            return;
        };
        if minimized {
            return;
        }
        let mode = if fullscreen {
            WindowMode::Fullscreen
        } else if maximized {
            WindowMode::Maximized
        } else {
            WindowMode::Normal
        };
        let mut geometry = self.last.unwrap_or_default();
        if mode == WindowMode::Normal {
            let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) else {
                return;
            };
            if !scale.is_finite() || scale <= 0.0 {
                return;
            }
            let size = size.to_logical::<u32>(scale);
            let dimensions = Dimensions {
                width: size.width,
                height: size.height,
            };
            if !dimensions.valid() {
                return;
            }
            geometry.size = dimensions;
        }
        geometry.mode = mode;
        self.last = Some(geometry);
    }

    fn persist(&mut self, force: bool) -> std::io::Result<()> {
        let Some(size) = self.last else {
            return Ok(());
        };
        if self.written == Some(size)
            || (!force
                && self
                    .last_write
                    .is_some_and(|last| last.elapsed() < Duration::from_millis(500)))
        {
            return Ok(());
        }
        let temporary = self.path.with_extension("tmp");
        let mut file = OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&temporary)?;
        file.write_all(&serde_json::to_vec(&size).map_err(std::io::Error::other)?)?;
        drop(file);
        fs::rename(temporary, &self.path)?;
        self.written = Some(size);
        self.last_write = Some(Instant::now());
        Ok(())
    }
}

pub(crate) fn remember(app: &AppHandle, force: bool) {
    // Smoke tests never register geometry state; they must not touch real preferences.
    let Some(state) = app.try_state::<Mutex<WindowSize>>() else {
        return;
    };
    let Ok(mut geometry) = state.lock() else {
        return;
    };
    if let Some(window) = app.get_webview_window("main") {
        geometry.capture(&window);
    }
    if let Err(error) = geometry.persist(force) {
        eprintln!("Could not save main window size: {error}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dimensions_validate_and_fit_smaller_display() {
        let size = Dimensions {
            width: 1400,
            height: 900,
        };
        assert!(size.valid());
        let fitted = size.fit(1000, 700);
        assert_eq!((fitted.width, fitted.height), (1000, 700));
        let minimum = size.fit(400, 300);
        assert_eq!((minimum.width, minimum.height), (MIN_WIDTH, MIN_HEIGHT));
        let invalid = Dimensions {
            width: 0,
            height: 0,
        };
        assert!(!invalid.valid());
    }

    #[test]
    fn geometry_roundtrip_and_corrupt_file_fallback() {
        let dir = std::env::temp_dir().join(format!("mailane-geometry-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("window-size.json");
        let mut state = WindowSize::load(path.clone());
        assert_eq!(state.last, None);
        let size = Dimensions {
            width: 1100,
            height: 740,
        };
        for mode in [
            WindowMode::Normal,
            WindowMode::Maximized,
            WindowMode::Fullscreen,
        ] {
            let geometry = Geometry { size, mode };
            state.last = Some(geometry);
            state.persist(true).unwrap();
            assert_eq!(WindowSize::load(path.clone()).last, Some(geometry));
        }
        fs::write(&path, br#"{"width":1100,"height":740}"#).unwrap();
        assert_eq!(
            WindowSize::load(path.clone()).last,
            Some(Geometry {
                size,
                mode: WindowMode::Normal,
            })
        );
        fs::write(&path, b"invalid").unwrap();
        assert_eq!(WindowSize::load(path).last, None);
        fs::remove_dir_all(dir).unwrap();
    }
}
