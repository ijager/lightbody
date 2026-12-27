# Lightbody

Shows bodily sensations on a 3D body in the browser.

## Sensations prototype

`sensations-prototype/` is a first prototype: a translucent figure of light, standing or seated cross-legged, with the seven chakras: root, sacral, solar plexus, heart, throat, third eye and crown. The third eye sits in the middle of the head and the crown on top of it; the others lie inside the body, along the spine, and glow through it on every side. Each has its own color, and can be switched on and off in the panel. Its name, or a tap on its glow, selects it and opens the same controls that points have, except moving and removing.

Tapping or clicking the body adds points of your own:

- With no point selected, a tap on the body adds a point and selects it.
- With a point selected, a tap on the body moves it. A ring of icons around it holds its controls: effect, size, strength or how cold or warm it is, pulse or speed, and remove.
- The effect icon opens the four effects to choose from. Any other icon turns the ring into a curved slider, with the value written in the bar below the body. The check mark, or a tap elsewhere, leads back to the icons.
- A tap on another point selects that one. While a point is selected, a tap in front of a chakra moves the point there instead of selecting the chakra. A tap beside the body, or Done, deselects.

The ring keeps its size when you zoom, and steps aside while the figure turns. Near the edge of the screen it opens as a fan to the free side, so that it never covers the point. Flows have the same ring.

The effects, for any point or chakra:

- **Pressure** is a still weight with tight rings.
- **Temperature** runs from cold, a still star of frost, to hot, a soft glow that slowly breathes. It shows its own color, also on a chakra.
- **Opening** is a flower whose petals open and close again. Each chakra has its own, with the traditional number of petals: root 4, sacral 6, solar plexus 10, heart 12, throat 16 and third eye 2. The crown, traditionally a thousand, has three full rings, and starts as sparks.
- **Sparks** are fine lights that rise and fade.

They differ in shape and movement as well as color. Opening and sparks have a speed. On the skin the effects lie flat and point outwards. Inside the body the flower faces the front, the sparks rise from a small ball, and the other two face the viewer.

Pressure and temperature can also pulse, from 32 to 160 times a minute. Each beat hits fast, widens the point and sends a ring out over the skin. The duty cycle, which joins the ring once a point pulses, runs from 10 to 90% and sets how much of each beat the point is on before it ebbs away. That sets it apart from the even breathing of warmth. The fastest stays below three flashes a second, for people whom flashing light can harm.

**Draw flow** draws a path for energy to move along:

- After pressing it, one stroke on the body draws the path, and energy runs in the direction of the stroke. A drag that starts beside the body, or two fingers, still turn the figure.
- A tap anywhere on the glow of a flow selects it, and a mouse lights it up first. The ring of icons opens at the spot that was tapped, with color, intensity, speed, reverse, continue and remove. A tap elsewhere on the flow brings the ring there. A tap beside it, or Done, deselects.
- **Continue**, the pencil, draws on from the end of the selected flow, marked by a circle. Turn the body in between, for example to go up the back, over the head and down the front. A gap between the circle and the new stroke is bridged over the skin. Undo takes back the last stroke.
- A stroke only continues over connected skin, so it does not jump from an arm to the hip behind it.

The bright line shows on the side of the body where it was drawn. From the other side only a soft glow shines through.

The line above the controls, such as "2 points, 1 flow", opens a list of everything placed. Choosing one selects it, and turns the body if it is on the far side.

Points and flows are stored as places on the skin, so they stay on the same spot in both poses.

### Run it

There is no build step. The page uses JavaScript modules, so it needs a local web server rather than opening the file directly:

```sh
python3 -m http.server 8000 --directory sensations-prototype
```

Then open http://localhost:8000. An internet connection is needed: Three.js 0.180.0 loads from jsDelivr and the font from Google Fonts.

### Files

- `index.html`: the page and its styles
- `app.js`: the 3D scene, the chakras, points and flows, and the controls
- `body.js`: the body mesh in both poses (generated, do not edit by hand)
- `source/build_body.py`: generates `body.js`

### The body model

The body is made from the [MakeHuman](https://github.com/makehumancommunity/makehuman) base mesh, blended from its female and male shapes. MakeHuman's core assets are released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain).

`body.js` is included, so rebuilding is only needed to change the body or its poses. The script needs Python 3 with NumPy and a MakeHuman checkout, and writes intermediate files to `/tmp/w/src`:

```sh
mkdir -p /tmp/w/src
python3 sensations-prototype/source/build_body.py path/to/makehuman body.js
```

Two optional arguments follow: another base mesh file, and a forearm roll in degrees for the seated pose (default 0). The values used for the included `body.js` were not recorded, so compare the result before replacing it.
