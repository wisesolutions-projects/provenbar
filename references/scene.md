# Drawing the scene

The top of the page is a drawing of what this project is about, and it builds itself as the project does. Save it as `.provenbar/scene.svg`, then run `provenbar scene` to check it.

## Choose the subject

Look at the project first: what it is for, who uses it, where they are, its name and brand colours. Draw the place or object its users would recognise. A bakery shop gets the shopfront; a flight tracker gets a control tower and runway; a recipe app gets a kitchen counter. If the drawing would suit any software project, choose again. Avoid laptops, code, gears, rockets and abstract blobs.

## Keep it professional

The page may be shown to a paying client. Aim for an architect's or engineer's presentation drawing, not a cartoon.

- Draw straight on, in true proportion, with real construction details: window bars, joints, railings, cables, fixings.
- Fine lines, about 0.7 to 1.6 units. Never thick outlines around flat shapes.
- Give materials depth with gentle gradients, thin repeating patterns (brick, slate, timber) and soft shadows under edges.
- Muted, related colours with one restrained accent. No bright primaries.
- Show the surroundings as thin outlines that fade out, so the subject stands alone.
- No characters, faces, bunting, puffy clouds, toy vehicles or bouncing.

Finished examples: the six projects in `examples/` of the repository (a clinic, a bakery, a control tower, a lighthouse, a glasshouse and an observatory), and `assets/default-scene.svg` in this skill. Match their finish, not their subject.

## Make it grow

Give parts a `data-at` number from 0 to 100. A part is a faint outline until the project reaches that percentage, then it turns solid.

```svg
<path data-at="24" d="..."/>
```

- Use 12 to 30 steps in the order the thing would really be made: foundations, walls, windows, then details.
- Keep a small detail for 90 and a quiet finish for 100, such as the lights coming on.
- Put `data-at` on the part itself. Do not set `opacity` on the same element.
- The ground, sky and distant background carry no `data-at`, so the page looks finished at 0%.

## Make it move

Add one quiet movement that belongs to the place: light crossing a facade, a lamp warming up, ripples on water. It should be seen within about ten seconds of opening the page, without pulling attention from the number. A movement nobody notices is the same as none. Use a `<style>` with `@keyframes`, or `<animate>`. A full cycle of 15 to 45 seconds works well. When the page opens, it also builds the drawing up from 0% to the current score, so keep the `data-at` steps evenly spread. A day-to-evening change must tint the whole width evenly, stay light enough behind the text, and only light windows or lamps that are already built (put the light inside a `data-at` group). The page adds a pause button and respects reduced motion.

## Composition

- `viewBox="0 0 1600 900"` on the `<svg>`.
- Put the whole subject between x 800 and 1420, standing on ground at y 850. The page keeps its text left of x 800 at every window size, so nothing solid may start further left.
- Fade faint background out before x 580.
- Draw ground, water, sky washes and tints from x -4000, and full-height tints from y -1500. Wide windows show that extra width. Give tint gradients `gradientUnits="userSpaceOnUse"` so they do not stretch.
- Leave the sky transparent. The page paints it with `theme.sky`.

## Colours

Set `theme` in `.provenbar/progress.json` to match the drawing: `sky` behind it, `paper` for the page, `ink` for text, `accent` for the chart. This is the one part of that file to edit by hand. `provenbar doctor` reports colours that are hard to read.

## Not allowed

Scripts, event handlers, links, `<image>`, `<foreignObject>`, `@import`, outside `url()` references, and files over 200 KB. If any appear, the page shows the default bridge instead.

## Look at it

Open the page at a wide size and at 375 px wide. Check that the number is easy to read, the subject is recognisable while half built, and the movement does not cross the text in a distracting way.
