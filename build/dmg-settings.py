# dmgbuild reads these variables and writes the Finder layout without opening Finder.
format = "UDZO"
files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
background = defines["background"]
window_rect = ((200, 200), (600, 300))
icon_locations = {"Mailane.app": (150, 130), "Applications": (450, 130)}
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
