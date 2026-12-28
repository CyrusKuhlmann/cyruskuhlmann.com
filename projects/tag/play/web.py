"""Runs the tag game's own main.py in a browser page (Pyodide). The game itself is not changed.

What a page does differently: it has no threads, it calls the game once per frame instead of the game looping, its window
is a canvas of a fixed size that the page scales, the hills are drawn in a faster way, and what should last goes into the
browser's storage.
"""
import os
import sys

import js

sys.path.insert(0, "/game")
os.chdir("/game")

import pygame

import opponents
import storage


class Now:
    """Stands in for threading.Thread: does the work at once."""

    def __init__(self, target, daemon=None):
        self.start = target

    def is_alive(self):
        return False


class threading:
    Thread = Now


opponents.threading = threading

try:
    saved = js.localStorage.getItem("tag-game")
    if saved:
        with open(storage.SAVE_PATH, "w", encoding="utf-8") as f:
            f.write(saved)
except Exception:  # storage is not allowed here
    pass

write = storage.Storage.save


def save(self):
    write(self)
    try:
        with open(self.path, encoding="utf-8") as f:
            js.localStorage.setItem("tag-game", f.read())
    except Exception:
        pass


storage.Storage.save = save

set_mode = pygame.display.set_mode
pygame.display.set_mode = lambda size=(0, 0), flags=0, *rest: set_mode((1280, 720))

import game_map
import main

build = game_map.MapRenderer._build_background


def build_background(self, width, height):
    """The hills are either solid or clear. Saying so draws them many times faster here, and looks the same."""
    build(self, width, height)
    clear = (255, 0, 255)
    layers = []
    for layer, parallax in self._hill_layers:
        fast = pygame.Surface(layer.get_size())
        fast.fill(clear)
        fast.blit(layer, (0, 0))
        fast.set_colorkey(clear, pygame.RLEACCEL)
        layers.append((fast, parallax))
    self._hill_layers = layers


game_map.MapRenderer._build_background = build_background


def toggle_fullscreen(self):
    self.fullscreen = not js.document.fullscreenElement
    js.toggleFullscreen()


main.Game.toggle_fullscreen = toggle_fullscreen
game = main.Game()
last = None


def frame(now):
    """One turn of Game.run(). now: milliseconds. Returns False once the player has quit."""
    global last
    if last is None:
        last = now
    if now - last < 1000 / game.settings["fps"] - 3:  # the screen is faster than the game wants to be
        return True
    dt = min(0.25, (now - last) / 1000)
    last = now
    game.time += dt
    for event in pygame.event.get():
        game.handle_event(event)
    game.update(dt)
    game.render()
    pygame.display.flip()
    if not game.running:
        game.store.save()
        pygame.quit()
    return game.running
