"""在 Windows 上将已打开的原生 DevTools 切换到 Network 面板。"""
import ctypes
import time

from PIL import ImageGrab

user32 = ctypes.windll.user32
# ImageGrab 返回物理像素；进程也必须感知 DPI，否则坐标会被 Windows 缩放。
user32.SetProcessDPIAware()
KEY_UP = 0x0002
LEFT_DOWN = 0x0002
LEFT_UP = 0x0004


def key(vk: int, up: bool = False) -> None:
    user32.keybd_event(vk, 0, KEY_UP if up else 0, 0)


def hotkey(*keys: int) -> None:
    for value in keys:
        key(value)
    for value in reversed(keys):
        key(value, True)


# Playwright 的键盘事件只发给页面渲染器，浏览器原生 DevTools 需要系统输入。
width, height = ImageGrab.grab().size
user32.SetCursorPos(int(width * 0.81), int(height * 0.30))
user32.mouse_event(LEFT_DOWN, 0, 0, 0, 0)
user32.mouse_event(LEFT_UP, 0, 0, 0, 0)
time.sleep(0.5)
# 固定最大化窗口中，Network 是 Elements、Console、Sources 右侧的页签。
# 直接点击可避免中文输入法将 DevTools 命令菜单中的 ASCII 转成拼音候选。
user32.SetCursorPos(int(width * 0.838), int(height * 0.192))
user32.mouse_event(LEFT_DOWN, 0, 0, 0, 0)
user32.mouse_event(LEFT_UP, 0, 0, 0, 0)
time.sleep(1)
