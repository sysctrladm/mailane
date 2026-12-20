# dmgbuild reads these variables and writes the Finder layout without opening Finder.
format = "UDZO"
compression_level = 9
files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
background = defines["background"]
# Finder stores a static rectangle, not a runtime centering instruction.
# Center on a representative 1440 x 900 logical-point display.
window_rect = ((400, 260), (640, 380))

# Background artwork is sized to the content area, excluding Finder chrome.
# Coordinates are in logical points, matching both background resolutions.
width, height = window_rect[1]
titlebar_height = 32
content_height = height - titlebar_height
icon_center_y = 172
icon_locations = {"Mailane.app": (width // 4, icon_center_y), "Applications": (3 * width // 4, icon_center_y)}
icon_size = 100
text_size = 13
# The background contains no duplicate app icons or Finder labels.
arrange_by = None
grid_spacing = 80
scroll_position = (0, 0)
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
include_icon_view_settings = True
