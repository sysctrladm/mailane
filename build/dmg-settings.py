# dmgbuild reads these variables and writes the Finder layout without opening Finder.
format = "UDZO"
files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
background = defines["background"]
window_rect = ((200, 200), (600, 300))

# Balance the icon AND its below-icon label in the content area.
# Finder label/gap allowance: 28 pt; screenshot showed ~14 pt upward correction.
width, height = window_rect[1]
label_allowance = 28
icon_center_y = (height - label_allowance) // 2
icon_locations = {"Mailane.app": (width // 4, icon_center_y), "Applications": (3 * width // 4, icon_center_y)}
icon_size = 100
text_size = 14
arrange_by = None
grid_spacing = 80
scroll_position = (0, 0)
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
include_icon_view_settings = True
