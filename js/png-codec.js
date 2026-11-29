/**
 * Lossless Pure-JS PNG Decoder & Encoder (RGBA8888 Uint8Array)
 *
 * Avoids Canvas 2D Premultiplied Alpha and Color Profile (gAMA/sRGB/iCCP) corruption,
 * preserving exact LSB steganography bits.
 */

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[n] = c >>> 0;
}

function crc32(typeBytes, dataBytes) {
    let c = 0xffffffff;
    for (let i = 0; i < typeBytes.length; i++) {
        c = CRC_TABLE[(c ^ typeBytes[i]) & 0xff] ^ (c >>> 8);
    }
    for (let i = 0; i < dataBytes.length; i++) {
        c = CRC_TABLE[(c ^ dataBytes[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
}

function readUInt32BE(buf, offset) {
    return (
        ((buf[offset] << 24) >>> 0) +
        (buf[offset + 1] << 16) +
        (buf[offset + 2] << 8) +
        buf[offset + 3]
    ) >>> 0;
}

function writeUInt32BE(buf, value, offset) {
    buf[offset] = (value >>> 24) & 0xff;
    buf[offset + 1] = (value >>> 16) & 0xff;
    buf[offset + 2] = (value >>> 8) & 0xff;
    buf[offset + 3] = value & 0xff;
}

async function zlibCompress(rawBytes) {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    writer.write(rawBytes);
    writer.close();
    const response = new Response(cs.readable);
    return new Uint8Array(await response.arrayBuffer());
}

async function zlibDecompress(compressedBytes) {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(compressedBytes).then(() => writer.close()).catch(() => {});
    const response = new Response(ds.readable);
    const ab = await response.arrayBuffer();
    await writePromise;
    return new Uint8Array(ab);
}

function paethPredictor(a, b, c) {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
}

export async function decodePNG(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);

    if (bytes.length < 8) {
        throw new Error('File is too small to be a valid PNG.');
    }
    for (let i = 0; i < 8; i++) {
        if (bytes[i] !== PNG_SIGNATURE[i]) {
            throw new Error('Invalid PNG signature. Please provide a valid PNG image.');
        }
    }

    let width = 0, height = 0, bitDepth = 0, colorType = 0, interlaceMethod = 0;
    let palette = null, trns = null;
    const idatChunks = [];

    let offset = 8;
    while (offset < bytes.length) {
        if (offset + 8 > bytes.length) break;
        const length = readUInt32BE(bytes, offset);
        const type = String.fromCharCode(
            bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7]
        );
        const dataStart = offset + 8;
        const dataEnd = dataStart + length;
        if (dataEnd + 4 > bytes.length) throw new Error(`Corrupted PNG chunk: ${type}`);
        const chunkData = bytes.subarray(dataStart, dataEnd);

        if (type === 'IHDR') {
            width = readUInt32BE(chunkData, 0);
            height = readUInt32BE(chunkData, 4);
            bitDepth = chunkData[8];
            colorType = chunkData[9];
            interlaceMethod = chunkData[12];
        } else if (type === 'PLTE') {
            palette = chunkData;
        } else if (type === 'tRNS') {
            trns = chunkData;
        } else if (type === 'IDAT') {
            idatChunks.push(chunkData);
        } else if (type === 'IEND') {
            break;
        }
        offset = dataEnd + 4;
    }

    if (!width || !height || idatChunks.length === 0) {
        throw new Error('Invalid PNG structure: missing IHDR or IDAT chunks.');
    }
    if (interlaceMethod !== 0) {
        throw new Error('Interlaced (Adam7) PNGs are not directly supported; please re-save as non-interlaced PNG.');
    }
    if (bitDepth !== 8 && !(colorType === 3 && (bitDepth === 1 || bitDepth === 2 || bitDepth === 4 || bitDepth === 8))) {
        throw new Error(`Unsupported PNG bit depth (${bitDepth}). Only 8-bit per channel PNGs are supported.`);
    }

    let totalIdatLen = 0;
    for (const c of idatChunks) totalIdatLen += c.length;
    const compressedData = new Uint8Array(totalIdatLen);
    let pos = 0;
    for (const c of idatChunks) {
        compressedData.set(c, pos);
        pos += c.length;
    }

    const decompressed = await zlibDecompress(compressedData);
    const channelsByColorType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
    const samplesPerPixel = channelsByColorType[colorType];
    if (!samplesPerPixel) throw new Error(`Unsupported PNG color type: ${colorType}`);

    const bitsPerPixel = samplesPerPixel * bitDepth;
    const bpp = Math.max(1, Math.ceil(bitsPerPixel / 8));
    const stride = Math.ceil((width * bitsPerPixel) / 8);

    const unfiltered = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
        const filterType = decompressed[y * (1 + stride)];
        const scanlineIn = y * (1 + stride) + 1;
        const scanlineOut = y * stride;
        const prevScanlineOut = (y - 1) * stride;

        for (let i = 0; i < stride; i++) {
            const raw = decompressed[scanlineIn + i];
            const a = i >= bpp ? unfiltered[scanlineOut + i - bpp] : 0;
            const b = y > 0 ? unfiltered[prevScanlineOut + i] : 0;
            const c = (y > 0 && i >= bpp) ? unfiltered[prevScanlineOut + i - bpp] : 0;

            let val;
            switch (filterType) {
                case 0: val = raw; break;
                case 1: val = (raw + a) & 0xff; break;
                case 2: val = (raw + b) & 0xff; break;
                case 3: val = (raw + ((a + b) >> 1)) & 0xff; break;
                case 4: val = (raw + paethPredictor(a, b, c)) & 0xff; break;
                default: throw new Error(`Unknown PNG filter type: ${filterType}`);
            }
            unfiltered[scanlineOut + i] = val;
        }
    }

    return convertToRGBA(unfiltered, width, height, colorType, bitDepth, stride, palette, trns);
}

function convertToRGBA(unfiltered, width, height, colorType, bitDepth, stride, palette, trns) {
    const rgba = new Uint8Array(width * height * 4);

    if (colorType === 6) {
        rgba.set(unfiltered.subarray(0, width * height * 4));
    } else if (colorType === 2) {
        const trnsR = trns && trns.length >= 6 ? trns[1] : -1;
        const trnsG = trns && trns.length >= 6 ? trns[3] : -1;
        const trnsB = trns && trns.length >= 6 ? trns[5] : -1;
        for (let i = 0, j = 0; i < width * height * 3; i += 3, j += 4) {
            const r = unfiltered[i];
            const g = unfiltered[i + 1];
            const b = unfiltered[i + 2];
            rgba[j] = r;
            rgba[j + 1] = g;
            rgba[j + 2] = b;
            rgba[j + 3] = (r === trnsR && g === trnsG && b === trnsB) ? 0 : 255;
        }
    } else if (colorType === 0) {
        const trnsGray = trns && trns.length >= 2 ? trns[1] : -1;
        for (let i = 0, j = 0; i < width * height; i++, j += 4) {
            const v = unfiltered[i];
            rgba[j] = v;
            rgba[j + 1] = v;
            rgba[j + 2] = v;
            rgba[j + 3] = (v === trnsGray) ? 0 : 255;
        }
    } else if (colorType === 4) {
        for (let i = 0, j = 0; i < width * height * 2; i += 2, j += 4) {
            const v = unfiltered[i];
            rgba[j] = v;
            rgba[j + 1] = v;
            rgba[j + 2] = v;
            rgba[j + 3] = unfiltered[i + 1];
        }
    } else if (colorType === 3) {
        if (!palette) throw new Error('Indexed PNG is missing PLTE chunk.');
        const mask = (1 << bitDepth) - 1;
        const pixelsPerByte = 8 / bitDepth;
        let outIdx = 0;
        for (let y = 0; y < height; y++) {
            const rowStart = y * stride;
            for (let x = 0; x < width; x++) {
                const byteOffset = rowStart + Math.floor(x / pixelsPerByte);
                const shift = 8 - bitDepth * ((x % pixelsPerByte) + 1);
                const paletteIndex = (unfiltered[byteOffset] >> shift) & mask;
                const pOffset = paletteIndex * 3;
                rgba[outIdx] = palette[pOffset] ?? 0;
                rgba[outIdx + 1] = palette[pOffset + 1] ?? 0;
                rgba[outIdx + 2] = palette[pOffset + 2] ?? 0;
                rgba[outIdx + 3] = (trns && paletteIndex < trns.length) ? trns[paletteIndex] : 255;
                outIdx += 4;
            }
        }
    }

    return { width, height, data: rgba };
}

function makeChunk(typeStr, dataBytes) {
    const typeBytes = new Uint8Array(4);
    for (let i = 0; i < 4; i++) typeBytes[i] = typeStr.charCodeAt(i);

    const chunk = new Uint8Array(12 + dataBytes.length);
    writeUInt32BE(chunk, dataBytes.length, 0);
    chunk.set(typeBytes, 4);
    chunk.set(dataBytes, 8);
    const crc = crc32(typeBytes, dataBytes);
    writeUInt32BE(chunk, crc, 8 + dataBytes.length);
    return chunk;
}

export async function encodePNG(width, height, rgbaData) {
    if (rgbaData.length !== width * height * 4) {
        throw new Error(`RGBA buffer size mismatch: expected ${width * height * 4}, got ${rgbaData.length}`);
    }

    const ihdr = new Uint8Array(13);
    writeUInt32BE(ihdr, width, 0);
    writeUInt32BE(ihdr, height, 4);
    ihdr[8] = 8;  // 8-bit depth
    ihdr[9] = 6;  // RGBA color type
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;
    const ihdrChunk = makeChunk('IHDR', ihdr);

    const stride = width * 4;
    const rawScanlines = new Uint8Array(height * (1 + stride));

    for (let y = 0; y < height; y++) {
        const outRow = y * (1 + stride);
        const inRow = y * stride;
        rawScanlines[outRow] = 1; // Filter type 1 (Sub)
        for (let i = 0; i < stride; i++) {
            const cur = rgbaData[inRow + i];
            const left = i >= 4 ? rgbaData[inRow + i - 4] : 0;
            rawScanlines[outRow + 1 + i] = (cur - left) & 0xff;
        }
    }

    const compressedIdat = await zlibCompress(rawScanlines);
    const idatChunk = makeChunk('IDAT', compressedIdat);
    const iendChunk = makeChunk('IEND', new Uint8Array(0));

    const totalLength = PNG_SIGNATURE.length + ihdrChunk.length + idatChunk.length + iendChunk.length;
    const pngBytes = new Uint8Array(totalLength);

    let offset = 0;
    pngBytes.set(PNG_SIGNATURE, offset);
    offset += PNG_SIGNATURE.length;
    pngBytes.set(ihdrChunk, offset);
    offset += ihdrChunk.length;
    pngBytes.set(idatChunk, offset);
    offset += idatChunk.length;
    pngBytes.set(iendChunk, offset);

    return pngBytes;
}
