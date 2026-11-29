import fs from "fs";
import path from "path";

const WORKER_URL = "https://rough-block-b431.aody5890.workers.dev";
const EMBED_MODEL = "nvidia/nemotron-3.5-embed-1b:free";
const DOCS_BASE = "docs";
const FILES = [
  "01-about.txt",
  "02-products.txt",
  "03-shipping.txt",
  "04-policy.txt",
  "05-contact.txt",
];
const CHUNK_SIZE = 500;
const OVERLAP = 100;
const DELAY_MS = 3500; // พัก 3.5 วินาทีต่อคำขอ กันเกิน 20 ครั้ง/นาที

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function makeChunks() {
  const chunks = [];
  for (const file of FILES) {
    const fullPath = path.join(DOCS_BASE, file);
    if (!fs.existsSync(fullPath)) throw new Error(`ไม่พบไฟล์ ${fullPath}`);
    const text = fs.readFileSync(fullPath, "utf8").trim();
    let start = 0, part = 1;
    while (start < text.length) {
      chunks.push({ source: file, part, text: text.slice(start, start + CHUNK_SIZE) });
      start += CHUNK_SIZE - OVERLAP;
      part++;
    }
  }
  return chunks;
}

async function embedText(text, retries = 4) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = await fetch(`${WORKER_URL}/api/v1/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: EMBED_MODEL, input: [text] }),
    });

    if (res.status === 429 && attempt < retries) {
      console.log(`ติดลิมิต 429 ชั่วคราว กำลังรอ 25 วินาทีแล้วลองใหม่ (${attempt}/${retries})...`);
      await sleep(25000);
      continue;
    }

    if (!res.ok) throw new Error(`Embed ล้มเหลว ${res.status}: ${await res.text()}`);

    const data = await res.json();
    const vec = data.data?.[0]?.embedding;
    if (!vec) throw new Error("ไม่ได้รับค่า embedding กลับมา");
    const norm = Math.hypot(...vec) || 1;
    return vec.map((x) => +(x / norm).toFixed(6));
  }
}

async function main() {
  const chunks = makeChunks();
  console.log(`หั่นเอกสารได้ ${chunks.length} ส่วน กำลังสร้างเวกเตอร์...`);
  const outChunks = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const v = await embedText(c.text);
    outChunks.push({ ...c, v });
    console.log(`เสร็จ ${i + 1}/${chunks.length} (${c.source} ส่วนที่ ${c.part})`);
    if (i < chunks.length - 1) await sleep(DELAY_MS);
  }
  const result = {
    model: EMBED_MODEL,
    dim: outChunks[0]?.v?.length || 0,
    created: new Date().toISOString().slice(0, 16).replace("T", " "),
    chunks: outChunks,
  };
  fs.writeFileSync("vectors.json", JSON.stringify(result, null, 2), "utf8");
  console.log("สร้าง vectors.json เรียบร้อยแล้ว!");
}

main().catch((e) => { console.error(e); process.exit(1); });
