# Reversible Image Censorship Tool (Web Edition v2.0)

Client-side browser application for reversible censorship (encryption and decryption) of PNG images. Compatible with any static web hosting (such as **GitHub Pages**) — **100% of computations happen locally in your browser** with zero server uploads.

## Preface
The idea to write a tool for reversible image censorship came to me when I decided to start moving to [Pixiv](https://www.pixiv.net/en/). I checked their rules and came across ones that require artists to censor genitals in their works, according to Japanese law (specifically, the infamous Article 175 of Japanese Criminal Code). I'm against censorship, but if I want to upload my explicit works to the site, I have to obey the rules.

As an unorthodox compromise, I came up with solutions for modifying images in ways that severely distort the specified "obscene" regions, similar to black bars and pixelization ("mosaics"). Unlike black bars and pixelization—which irreversibly destroy the original image information—these methods modify pixels in a mathematically bijective way that can be 100% reverted to the original, uncensored image.

## Key Improvements in v2.0 (Web Stack)
- **Interactive Browser GUI:** Draw, move, and resize censored regions directly on the image canvas with mouse zoom & pan, live censorship preview, drag-and-drop, and clipboard paste (`Ctrl+V`).
- **Custom Lossless Binary PNG Codec (`js/png-codec.js`):** Decodes and encodes raw `RGBA8888` bytes directly from PNG chunks (`IHDR`, `PLTE`, `tRNS`, `IDAT`, `IEND`), bypassing browser 2D Canvas *Premultiplied Alpha* and *Color Profile (`gAMA`/`sRGB`/`iCCP`)* corruption so LSB steganography bits are preserved with 100% accuracy.
- **Automatic Mode Detection:** Dropping a censored PNG automatically detects the hidden metadata row, extracts the regions and scale factor, and restores the original image in one click.
- **Improved Algorithms & Metadata Validation:**
  - Dropped the fragile *Hiding* (`alpha = 0`) method.
  - **Mixing:** Replaced the 6× matrix transpose (which failed on perfect squares) with a deterministic SplitMix32 Fisher-Yates block permutation that scrambles regions of any aspect ratio (including `N×N` squares) and preserves sub-pixel offsets when upscaled (`scale > 1`).
  - **Subtracting:** Fixed the `+1px` out-of-bounds spill bug and added an anti-silhouette checkerboard bias so flat-colored areas do not turn into black silhouettes.
  - **Noising:** Fixed the inverse channel-rotation order during uncensoring and replaced the linear formula with a non-linear 32-bit coordinate+channel hash, eliminating visible grid patterns.
  - **Metadata Row v2:** Added a format signature bit, contiguous region slot validation, and safe scale bounds checking.

## Censorship Methods
There are **3 reversible censorship methods**, which can be used individually or combined:

### 1. "Mixing" method (`js/methods/mixer.js`)
Permutes pixel positions in the specified region using a deterministic bijective Fisher-Yates shuffle seeded by the region's unscaled dimensions. Works on any region shape, including perfect squares, and supports integer-upscaled pixel art (`scale >= 1`).

### 2. "Subtracting" method (`js/methods/subtractor.js`)
Applies a 2D checkerboard differential subtraction pass horizontally and vertically with a deterministic positional bias, staying strictly inside the specified region boundaries.

### 3. "Noising" method (`js/methods/noiser.js`)
Adds an independent non-linear pseudo-random byte offset (modulo 256) to each RGB channel based on pixel coordinates and rotates color channels (`R → G → B → R`).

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
Because the project uses standard ES Modules (`<script type="module">`) and zero server-side dependencies, you can host it directly on **GitHub Pages** or run any local static file server:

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
- __"Hiding" method (deleted from the release): @74363, @unitrader__
- Additional data row: @tasadar2, @74363, @unitrader
