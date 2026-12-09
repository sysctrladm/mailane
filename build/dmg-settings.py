# dmgbuild reads these variables and writes the Finder layout without opening Finder.
format = "UDZO"
compression_level = 9
files = [defines["app"]]
symlinks = {"Applications": "/Applications"}
background = defines["background"]
window_rect = ((200, 200), (600, 300))

# Finder's 300-point window includes the title bar. Icon positions are
# relative to the content area. Calibrate visible icon and label bounds
# from the v0.6.0 Retina screenshot, rather than the nominal icon box.
width, height = window_rect[1]
titlebar_height = 32
content_height = height - titlebar_height
visible_top_offset = 40
visible_bottom_offset = 74
icon_center_y = (content_height + visible_top_offset - visible_bottom_offset) // 2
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
