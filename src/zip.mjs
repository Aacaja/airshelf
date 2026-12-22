import fs from 'node:fs';
import path from 'node:path';

// Precompute CRC32 table once (~1KB)
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32Update(crc, buf) {
  let c = crc ^ 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosTimeDate(date) {
  const d = date instanceof Date ? date : new Date();
  const year = Math.max(1980, d.getFullYear()) - 1980;
  const dosDate = (year << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  return { dosDate, dosTime };
}

async function writeChunk(stream, buffer) {
  if (stream.destroyed) throw new Error('Stream closed');
  if (!stream.write(buffer)) {
    await new Promise((resolve, reject) => {
      const onDrain = () => {
        cleanup();
        resolve();
      };
      const onClose = () => {
        cleanup();
        reject(new Error('Stream closed'));
      };
      const cleanup = () => {
        stream.off('drain', onDrain);
        stream.off('close', onClose);
        stream.off('error', onClose);
      };
      stream.once('drain', onDrain);
      stream.once('close', onClose);
      stream.once('error', onClose);
    });
  }
}

/**
 * Recursively collect all files for ZIP streaming.
 * Each entry: { absPath, zipName, size, mtime, isDir }
 */
export async function collectZipEntries(items) {
  const out = [];

  async function walk(absPath, zipPrefix) {
    const stat = await fs.promises.stat(absPath);
    if (stat.isDirectory()) {
      const children = await fs.promises.readdir(absPath);
      if (children.length === 0) {
        out.push({
          absPath,
          zipName: zipPrefix.endsWith('/') ? zipPrefix : `${zipPrefix}/`,
          size: 0,
          mtime: stat.mtime,
          isDir: true,
        });
        return;
      }
      for (const child of children) {
        if (child.endsWith('.airshelf.part')) continue;
        await walk(path.join(absPath, child), `${zipPrefix}/${child}`);
      }
    } else if (stat.isFile()) {
      out.push({
        absPath,
        zipName: zipPrefix,
        size: stat.size,
        mtime: stat.mtime,
        isDir: false,
      });
    }
  }

  for (const item of items) {
    const baseName = item.zipName || path.basename(item.absPath);
    await walk(item.absPath, baseName);
  }

  return out;
}

/**
 * Stream files directly as a standard ZIP (Store method + data descriptor + UTF-8 flag)
 * into a writable stream (e.g. HTTP response) with O(1) memory footprint.
 */
export async function streamZipToResponse(entries, res) {
  const centralRecords = [];
  let offset = 0;

  // General purpose bit flag:
  // bit 3 (0x0008): Data descriptor follows file data (so CRC is computed on-the-fly in 1 pass!)
  // bit 11 (0x0800): UTF-8 filename encoding
  const GP_FLAGS = 0x0808;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.zipName.replace(/\\/g, '/'), 'utf8');
    const { dosDate, dosTime } = dosTimeDate(entry.mtime);
    const localHeaderOffset = offset;

    // Local File Header (30 bytes + filename)
    const lfh = Buffer.allocUnsafe(30);
    lfh.writeUInt32LE(0x04034b50, 0); // signature
    lfh.writeUInt16LE(20, 4);         // version needed (2.0)
    lfh.writeUInt16LE(GP_FLAGS, 6);   // flags
    lfh.writeUInt16LE(0, 8);          // method: 0 = STORE (fastest on LAN, zero CPU)
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(0, 14);         // crc32 (in data descriptor)
    lfh.writeUInt32LE(0, 18);         // compressed size (in data descriptor)
    lfh.writeUInt32LE(0, 22);         // uncompressed size (in data descriptor)
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);         // extra length

    await writeChunk(res, lfh);
    await writeChunk(res, nameBuf);
    offset += 30 + nameBuf.length;

    let crc = 0;
    let writtenSize = 0;

    if (!entry.isDir) {
      const readStream = fs.createReadStream(entry.absPath, { highWaterMark: 256 * 1024 });
      for await (const chunk of readStream) {
        crc = crc32Update(crc, chunk);
        writtenSize += chunk.length;
        await writeChunk(res, chunk);
      }
      offset += writtenSize;
    }

    // Data Descriptor (16 bytes with optional signature 0x08074b50)
    const dd = Buffer.allocUnsafe(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc >>> 0, 4);
    dd.writeUInt32LE(writtenSize >>> 0, 8);
    dd.writeUInt32LE(writtenSize >>> 0, 12);
    await writeChunk(res, dd);
    offset += 16;

    // Central Directory Header (46 bytes + filename)
    const cdh = Buffer.allocUnsafe(46);
    cdh.writeUInt32LE(0x02014b50, 0); // signature
    cdh.writeUInt16LE(20, 4);         // version made by
    cdh.writeUInt16LE(20, 6);         // version needed
    cdh.writeUInt16LE(GP_FLAGS, 8);   // flags
    cdh.writeUInt16LE(0, 10);         // method: STORE
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc >>> 0, 16);
    cdh.writeUInt32LE(writtenSize >>> 0, 20);
    cdh.writeUInt32LE(writtenSize >>> 0, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);         // extra length
    cdh.writeUInt16LE(0, 32);         // comment length
    cdh.writeUInt16LE(0, 34);         // disk number
    cdh.writeUInt16LE(0, 36);         // internal attrs
    cdh.writeUInt32LE(entry.isDir ? 0x10 : 0, 38); // external attrs
    cdh.writeUInt32LE(localHeaderOffset >>> 0, 42);

    centralRecords.push(Buffer.concat([cdh, nameBuf]));
  }

  const cdOffset = offset;
  let cdSize = 0;
  for (const rec of centralRecords) {
    await writeChunk(res, rec);
    cdSize += rec.length;
  }

  // End of Central Directory (22 bytes)
  const eocd = Buffer.allocUnsafe(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(centralRecords.length & 0xffff, 8);
  eocd.writeUInt16LE(centralRecords.length & 0xffff, 10);
  eocd.writeUInt32LE(cdSize >>> 0, 12);
  eocd.writeUInt32LE(cdOffset >>> 0, 16);
  eocd.writeUInt16LE(0, 20);

  await writeChunk(res, eocd);
  res.end();
}
