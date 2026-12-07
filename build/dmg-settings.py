# dmgbuild reads these variables and writes the Finder layout without opening Finder.
format = "UDZO"
files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
background = defines["background"]
window_rect = ((200, 200), (600, 230))
icon_locations = {"Mailane.app": (125, 105), "Applications": (475, 105)}
icon_size = 100
text_size = 14
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
include_icon_view_settings = True
