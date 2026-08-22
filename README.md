# Echo Location Turn

Turn-based hex tactics in a neon cavern. You are **Kairo**, a sonar-sighted bat navigator. Blast moths so the echo **chains** into nearby enemies — each bounce multiplies your score.

Built in **Three.js** (WebGL). HUD, palette, and silhouette language match the design mockup.

## Run

```bash
cd /home/ubuntu/threejs_echolocationturn
python3 -m http.server 8765 --bind 127.0.0.1
```

Or `./start.sh`. Then open **http://127.0.0.1:8765** (ES modules will not load from `file://`).

## Controls

| Input | Action |
|---|---|
| **W A S D** / arrows / **Q E** | Step to an adjacent hex |
| **Click** a walkable hex | Move (range 2, or 4 with Sonar Dash) |
| **Click** an enemy | Fire the selected ability |
| **1** | Ping Scan — reveal signatures in range |
| **2** | Sonar Dash — next move uses range 4 |
| **3** | Screech Blast — directed attack that can chain |
| **4** | Resonance Pulse — AoE around Kairo, starts chains |
| **5** / **Enter** / **Space** | End Turn |
| **P** / **Esc** | Pause |
| **M** | Mute |

HUD buttons at the bottom match the mockup: Ping Scan, Sonar Dash, Screech Blast, Resonance Pulse, End Turn.

## Objective

Clear the cavern of echo-signatures. **Orange moths** are chain catalysts — hitting one jumps the blast to nearby moths and spiders. Combo gauge fills with chains and raises the **X** multiplier. Collect cyan crystals (bottom-right, 4/5 in the continue cave) to restore sonar. Spiders close in on their turn and bite if adjacent.

**Continue Cave** starts mid-run (LVL 14 Kairo, score 52,840, combo X4.2) matching the mockup. **New Descent** starts a fresh cavern.

## Design match

Title wordmark, hexagonal Kairo portrait, HEALTH / SONAR bars, SCORE + rainbow combo gauge, circular SONAR RADAR, CHAIN REACTION banner, five ability slots, and crystal inventory follow `game_design.png`. The 3D scene is a perspective cavern with glowing hex tiles, sonar rings, cyan mushrooms, crystals, and neon wireframe fauna.
