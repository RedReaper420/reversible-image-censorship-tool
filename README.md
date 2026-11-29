[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/Version-1.0.1-crimson.svg)](https://github.com/RedReaper420/reversible-image-censorship-tool/releases)
[![Live Demo](https://img.shields.io/badge/Demo-Online-brightgreen.svg)](https://redreaper420.github.io/reversible-image-censorship-tool/)

# Reversible Image Censorship Tool

Client-side browser application for reversible censorship (encryption and decryption) of PNG images. Compatible with any static web hosting (such as **[GitHub Pages](https://redreaper420.github.io/reversible-image-censorship-tool/)**) - **100% of computations happen locally in your browser** with zero server uploads.

## Preface
The idea to write a tool for reversible image censorship came to me when I decided to start uploading my art on [Pixiv](https://www.pixiv.net/en/). I checked their rules and came across ones that require artists to censor genitals in their works, according to Japanese law (specifically, the infamous Article 175 of Japanese Criminal Code). I'm against censorship, but if I want to upload my explicit works to the site, I have to obey the rules.

As an unorthodox compromise, I came up with solutions for modifying images in ways that severely distort the specified "obscene" regions, similar to traditional black bars and pixelization ("mosaics"). But unlike black bars and pixelization - which irreversibly destroy the original image information - these methods modify pixels in a mathematically bijective way that can be 100% reverted to the original, uncensored image.

## Censorship Methods
The app has **3 reversible censorship methods** available, which can be used individually or combined:

### 1. "Mixing" method (`js/methods/mixer.js`)
Permutes pixel positions in the specified region using a deterministic bijective Fisher-Yates shuffle seeded by the region's unscaled dimensions. Affected regions look like through frosted glass.

### 2. "Subtracting" method (`js/methods/subtractor.js`)
Applies a 2D checkerboard differential subtraction pass horizontally and vertically with a deterministic positional bias. Affected regions look like a random color noise with a horizontal lines pattern.

### 3. "Noising" method (`js/methods/noiser.js`)
Adds an independent non-linear pseudo-random byte offset (modulo 256) to each RGB channel based on pixel coordinates and rotates color channels (`R → G → B → R`). Affected regions look like a random color noise.

## Steganographic Metadata Row (`js/data.js`)
When censoring an image, the bottom row of the image is duplicated and appended (`height + 1`). Metadata required for automatic uncensoring is injected into the Least Significant Bit (1 bit per R, G, B channel) from right to left:

| Pixels (from right) | R channel LSB | G channel LSB | B channel LSB |
| - | - | - | - |
| `1` | Mixing flag | Noising flag | Scale mark (`0`) |
| `1` | Format v2 signature (`1`) | Subtracting flag | Scale mark (`1`) |
| `16` | Reg. 1 Position X | Reg. 2 Position X | Reg. 3 Position X |
| `16` | Reg. 1 Position Y | Reg. 2 Position Y | Reg. 3 Position Y |
| `16` | Reg. 1 Size X | Reg. 2 Size X | Reg. 3 Size X |
| `16` | Reg. 1 Size Y | Reg. 2 Size Y | Reg. 3 Size Y |

**Total minimum width:** `66` pixels (supports 3 regions). Every additional `64` pixels of image width adds capacity for 3 more regions.

## Usage & Static Hosting
Because the project uses standard ES Modules (`<script type="module">`) and zero server-side dependencies, you can host it directly on any static file server or run it locally:

```bash
# Run locally with Python's built-in HTTP server:
python -m http.server 8000

# Or with Node.js:
npx serve .
```
Then open `http://localhost:8000` in your browser.

## Afterword
I want to say thank you to people from Discord who gave me some hints on the original tool implementation:
- "Noising" method (hue shift part): @unitrader
- "Mixing" method: @reverse_mitts
- _"Hiding" method (deleted from the release): @74363, @unitrader_
- Additional data row: @tasadar2, @74363, @unitrader
