import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const IS_VERCEL = Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL);

function resolveListenPort(): number {
  const portArgIdx = process.argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  if (portArgIdx !== -1) {
    const raw = process.argv[portArgIdx].includes('=')
      ? process.argv[portArgIdx].split('=')[1]
      : process.argv[portArgIdx + 1];
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT || 0);
  const nginxPort = Number(process.env.NGINX_PORT || 0);
  if (process.env.NODE_ENV !== 'production' && envPort && nginxPort && envPort === nginxPort) {
    return Number(process.env.DEFAULT_APP_PORT || 3000);
  }
  return envPort || 3000;
}

const PORT = resolveListenPort();
const DATA_DIR = IS_VERCEL
  ? path.join(os.tmpdir(), 'ma-banu-hasyim-data')
  : path.join(__dirname, '.data');
const QUIZZES_FILE = path.join(DATA_DIR, 'quizzes.json');
const MASTER_STUDENTS_FILE = path.join(DATA_DIR, 'master-students.json');
const CBT_QUIZZES_FILE = path.join(DATA_DIR, 'cbt-quizzes.json');

interface QuizQuestionRecord {
  id: string;
  type: 'pg' | 'esai';
  question: string;
  options: string[];
  correctAnswerIndex: number;
  explanation: string;
  essayRubric: string;
  points: number;
}

interface QuizSubmissionRecord {
  id: string;
  submittedAt: string;
  studentId?: string;
  nisn: string;
  studentName: string;
  kelasLabel: string;
  answers: Record<string, string | number>;
  pgCorrect: number;
  pgTotal: number;
  pgScore: number;
  essayScores: Record<string, number>;
  totalScore: number;
  status: 'graded' | 'needs_essay_review';
}

interface PublishedQuizRecord {
  code: string;
  id: string;
  judul: string;
  mapel: string;
  kelasId: string;
  kelasLabel: string;
  tpKey: string;
  tpLabel: string;
  durationMinutes: number;
  isOpen: boolean;
  createdAt: string;
  updatedAt: string;
  questions: QuizQuestionRecord[];
  roster: Array<{ id: string; nisn: string; nama: string }>;
  submissions: QuizSubmissionRecord[];
}

function ensureDataStore(): Record<string, PublishedQuizRecord> {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(QUIZZES_FILE)) {
    fs.writeFileSync(QUIZZES_FILE, JSON.stringify({}), 'utf8');
    return {};
  }
  try {
    const raw = fs.readFileSync(QUIZZES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveQuizzesStore(store: Record<string, PublishedQuizRecord>): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(QUIZZES_FILE, JSON.stringify(store, null, 2), 'utf8');
}

interface MasterClassRecord {
  id: string;
  tingkat: '10' | '11' | '12';
  nama: string;
  jurusan: string;
  waliKelas?: string;
}

interface MasterStudentRecord {
  id: string;
  nisn: string;
  nama: string;
  jk: 'L' | 'P';
  kelasId: string;
  status: 'aktif' | 'nonaktif';
}

interface MasterStudentsStore {
  classes: MasterClassRecord[];
  students: MasterStudentRecord[];
  deletedStudentIds: string[];
  adminLockedForTeachers: boolean;
  updatedAt: string | null;
}

function readMasterStudentsStore(): MasterStudentsStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(MASTER_STUDENTS_FILE)) {
    return {
      classes: [],
      students: [],
      deletedStudentIds: [],
      adminLockedForTeachers: false,
      updatedAt: null,
    };
  }
  try {
    const raw = fs.readFileSync(MASTER_STUDENTS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      classes: Array.isArray(parsed?.classes) ? parsed.classes : [],
      students: Array.isArray(parsed?.students) ? parsed.students : [],
      deletedStudentIds: Array.isArray(parsed?.deletedStudentIds)
        ? parsed.deletedStudentIds.map(String)
        : [],
      adminLockedForTeachers: Boolean(parsed?.adminLockedForTeachers),
      updatedAt: parsed?.updatedAt ? String(parsed.updatedAt) : null,
    };
  } catch {
    return {
      classes: [],
      students: [],
      deletedStudentIds: [],
      adminLockedForTeachers: false,
      updatedAt: null,
    };
  }
}

function saveMasterStudentsStore(store: MasterStudentsStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(MASTER_STUDENTS_FILE, JSON.stringify(store, null, 2), 'utf8');
}

interface CbtQuizzesStore {
  items: Array<Record<string, unknown>>;
  deletedIds: string[];
  updatedAt: string | null;
}

function readCbtQuizzesStore(): CbtQuizzesStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(CBT_QUIZZES_FILE)) {
    return { items: [], deletedIds: [], updatedAt: null };
  }
  try {
    const raw = fs.readFileSync(CBT_QUIZZES_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      items: Array.isArray(parsed?.items) ? parsed.items : [],
      deletedIds: Array.isArray(parsed?.deletedIds) ? parsed.deletedIds.map(String) : [],
      updatedAt: parsed?.updatedAt ? String(parsed.updatedAt) : null,
    };
  } catch {
    return { items: [], deletedIds: [], updatedAt: null };
  }
}

function saveCbtQuizzesStore(store: CbtQuizzesStore): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(CBT_QUIZZES_FILE, JSON.stringify(store, null, 2), 'utf8');
}

function getGenAI(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY belum terpasang pada Environment Variables server (Vercel / Secrets). Gunakan tombol "Opsi Prompt / Tempel JSON", atau pasang GEMINI_API_KEY di Environment Variables Vercel / Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseGeminiJson<T = Record<string, unknown>>(rawText: string | undefined): T {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) {
    throw new Error('Respons AI kosong.');
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : trimmed).trim();
  try {
    return JSON.parse(candidate) as T;
  } catch {
    const startObj = candidate.indexOf('{');
    const endObj = candidate.lastIndexOf('}');
    if (startObj !== -1 && endObj > startObj) {
      return JSON.parse(candidate.slice(startObj, endObj + 1)) as T;
    }
    throw new Error('Format JSON dari AI tidak valid.');
  }
}

function formatGeminiError(err: unknown, fallbackMsg: string): { status: number; message: string } {
  const rawMsg = err instanceof Error ? err.message : String(err || fallbackMsg);
  const lower = rawMsg.toLowerCase();

  if (lower.includes('gemini_api_key')) {
    return { status: 400, message: rawMsg };
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403') || lower.includes('401')) {
    return {
      status: 403,
      message:
        'API Key Gemini tidak valid atau ditolak. Periksa API Key di Settings > Secrets, atau gunakan menu "Opsi Prompt / Tempel JSON".',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Kuota Gemini API sedang penuh (429). Tunggu sebentar atau gunakan menu "Opsi Prompt / Tempel JSON".',
    };
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand') || lower.includes('overloaded')) {
    return {
      status: 503,
      message:
        'Server Gemini AI sedang padat sementara (503). Silakan klik Generate lagi beberapa detik lagi, atau gunakan "Opsi Prompt / Tempel JSON".',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Model AI tidak ditemukan (${rawMsg}). Silakan gunakan menu "Opsi Prompt / Tempel JSON".`,
    };
  }
  return { status: 500, message: rawMsg || fallbackMsg };
}

async function generateContentWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0],
  maxAttempts = IS_VERCEL ? 2 : 3
) {
  let lastErr: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransient =
        msg.includes('503') ||
        msg.includes('unavailable') ||
        msg.includes('high demand') ||
        msg.includes('overloaded') ||
        msg.includes('429') ||
        msg.includes('timeout') ||
        msg.includes('fetch failed');
      if (!isTransient || attempt === maxAttempts - 1) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 750 * (attempt + 1)));
    }
  }
  throw lastErr;
}

function computeSubmissionScores(
  quiz: PublishedQuizRecord,
  answers: Record<string, string | number>,
  essayScoresInput?: Record<string, number>
): {
  pgCorrect: number;
  pgTotal: number;
  pgScore: number;
  essayScores: Record<string, number>;
  totalScore: number;
  status: 'graded' | 'needs_essay_review';
} {
  const pgQuestions = quiz.questions.filter((q) => q.type === 'pg');
  const essayQuestions = quiz.questions.filter((q) => q.type === 'esai');

  let pgCorrect = 0;
  let pgEarnedPts = 0;
  let pgMaxPts = 0;

  for (const q of pgQuestions) {
    const pts = Number(q.points) > 0 ? Number(q.points) : 10;
    pgMaxPts += pts;
    const ans = answers[q.id];
    if (ans !== undefined && ans !== '' && Number(ans) === Number(q.correctAnswerIndex)) {
      pgCorrect += 1;
      pgEarnedPts += pts;
    }
  }

  const pgScore = pgMaxPts > 0 ? Math.round((pgEarnedPts / pgMaxPts) * 100) : 0;

  const essayScores: Record<string, number> = {};
  let essayEarnedPts = 0;
  let essayMaxPts = 0;
  let allEssayGraded = true;

  for (const q of essayQuestions) {
    const pts = Number(q.points) > 0 ? Number(q.points) : 20;
    essayMaxPts += pts;
    const val = essayScoresInput ? essayScoresInput[q.id] : undefined;
    if (typeof val === 'number' && !Number.isNaN(val)) {
      const clamped = Math.max(0, Math.min(pts, val));
      essayScores[q.id] = clamped;
      essayEarnedPts += clamped;
    } else {
      allEssayGraded = false;
    }
  }

  const totalMax = pgMaxPts + essayMaxPts;
  const totalEarned = pgEarnedPts + essayEarnedPts;
  const totalScore = totalMax > 0 ? Math.round((totalEarned / totalMax) * 100) : 0;

  return {
    pgCorrect,
    pgTotal: pgQuestions.length,
    pgScore,
    essayScores,
    totalScore,
    status: essayQuestions.length > 0 && !allEssayGraded ? 'needs_essay_review' : 'graded',
  };
}

function generateAccessCode(existing: Record<string, PublishedQuizRecord>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 25; attempt++) {
    let part = '';
    for (let i = 0; i < 5; i++) {
      part += chars[Math.floor(Math.random() * chars.length)];
    }
    const code = `MA-${part}`;
    if (!existing[code]) return code;
  }
  return `MA-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

export function createApiApp(): express.Express {
  const app = express();
  app.use((req, _res, next) => {
    const r = req as express.Request & { _body?: boolean; readableEnded?: boolean };
    if (r._body !== true && r.body !== undefined && (r.readableEnded || IS_VERCEL)) {
      r._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '6mb' }));

  app.get('/api/health', (_req, res) => {
    const rawKey = (process.env.GEMINI_API_KEY || '').trim();
    res.json({
      ok: true,
      runtime: IS_VERCEL ? 'vercel' : 'node',
      hasGeminiKey: Boolean(rawKey && rawKey !== 'MY_GEMINI_API_KEY'),
    });
  });

  // Endpoint materi ajar (kompatibel dengan Konten Materi & Bahan Ajar Mendalam)
  app.post('/api/generate-materi', async (req, res) => {
    try {
      const ai = getGenAI();
      const { mode, prompt, meeting, identitas, cp, tp, kbc, unit } = req.body || {};

      if (mode === 'bahan-ajar-mendalam' && prompt) {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: String(prompt),
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                judul: { type: Type.STRING },
                subjudul: { type: Type.STRING },
                pengantar: { type: Type.STRING },
                tujuan: { type: Type.ARRAY, items: { type: Type.STRING } },
                konsep_kunci: { type: Type.ARRAY, items: { type: Type.STRING } },
                uraian: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      subbab: { type: Type.STRING },
                      isi: { type: Type.STRING },
                    },
                  },
                },
                contoh_penerapan: { type: Type.ARRAY, items: { type: Type.STRING } },
                integrasi_kbc: { type: Type.STRING },
                miskonsepsi: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      keliru: { type: Type.STRING },
                      klarifikasi: { type: Type.STRING },
                    },
                  },
                },
                rangkuman: { type: Type.ARRAY, items: { type: Type.STRING } },
                glosarium: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      istilah: { type: Type.STRING },
                      makna: { type: Type.STRING },
                    },
                  },
                },
                refleksi: { type: Type.ARRAY, items: { type: Type.STRING } },
                latihan: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      pertanyaan: { type: Type.STRING },
                      jenis: { type: Type.STRING },
                      arah_jawaban: { type: Type.STRING },
                    },
                  },
                },
                referensi: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
            },
          },
        });
        const parsed = JSON.parse((response.text ?? '{}').trim());
        res.json({ bahanAjar: parsed });
        return;
      }

      const contentPrompt = `Susun materi pembelajaran untuk Madrasah Aliyah (Pertemuan ${meeting || 1}).
Mata Pelajaran: ${identitas?.mapel || '-'}
Kelas/Fase: ${identitas?.kelas || '-'}
Tujuan Pembelajaran: ${tp?.tp || tp?.lingkup || '-'}
Elemen CP: ${tp?.elemen || '-'}
Materi Pokok Awal: ${unit?.pokok || '-'}
Submateri Awal: ${unit?.subMateri || '-'}
Tema KBC: ${kbc?.tema || unit?.kbc || '-'}

Susun secara naratif, bermakna, dan mudah dipahami peserta didik (bukan tabel).
Kembalikan JSON dengan field: pokok, subMateri, ringkasan (1-3 kalimat pengantar), rincian (array 3-6 pokok bahasan), kegiatan (gambaran aktivitas belajar mengamati, diskusi, praktik, refleksi), media (rekomendasi visual konkret dan penempatannya), sumber (sumber belajar umum terpercaya), pemantik (3 pertanyaan pemantik), profil (dimensi profil lulusan yang sesuai).`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: contentPrompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              pokok: { type: Type.STRING },
              subMateri: { type: Type.STRING },
              ringkasan: { type: Type.STRING },
              rincian: { type: Type.ARRAY, items: { type: Type.STRING } },
              kegiatan: { type: Type.STRING },
              media: { type: Type.STRING },
              sumber: { type: Type.STRING },
              pemantik: { type: Type.STRING },
              profil: { type: Type.STRING },
            },
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json({ materi: parsed });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menyusun materi dengan Gemini AI.';
      res.status(500).json({ error: message });
    }
  });

  // Generator Soal Kuis Interaktif dari Bahan Ajar Mendalam
  app.post('/api/generate-quiz', async (req, res) => {
    if (req.body?.mode === 'cbt-html') {
      await handleGenerateCbtQuiz(req, res);
      return;
    }
    try {
      const ai = getGenAI();
      const {
        materiText = '',
        judul = '',
        mapel = '',
        kelas = '',
        tp = '',
        jumlahPG = 5,
        jumlahEsai = 2,
        tingkatKesulitan = 'Campuran (LOTS & HOTS)',
      } = req.body || {};

      if (!String(materiText).trim()) {
        res.status(400).json({ error: 'Teks bahan ajar tidak boleh kosong.' });
        return;
      }

      const pgCount = Math.max(0, Math.min(25, Number(jumlahPG) || 0));
      const esaiCount = Math.max(0, Math.min(10, Number(jumlahEsai) || 0));
      if (pgCount + esaiCount === 0) {
        res.status(400).json({ error: 'Jumlah soal Pilihan Ganda atau Esai minimal 1.' });
        return;
      }

      const prompt = `Anda adalah guru profesional Madrasah Aliyah dan pembuat asesmen pembelajaran mendalam.
Buatlah soal kuis interaktif berdasarkan bahan ajar berikut.

IDENTITAS:
- Judul Kuis: ${judul || 'Kuis Pembelajaran'}
- Mata Pelajaran: ${mapel || '-'}
- Kelas: ${kelas || '-'}
- Tujuan Pembelajaran: ${tp || '-'}
- Tingkat Kesulitan: ${tingkatKesulitan}

BAHAN AJAR MENDALAM:
${String(materiText).slice(0, 18000)}

INSTRUKSI:
1. Buat tepat ${pgCount} soal Pilihan Ganda (type: "pg") dengan tepat 4 atau 5 opsi jawaban yang masuk akal, tidak ambigu, dan berimbang. Sertakan indeks jawaban benar (correctAnswerIndex: 0 untuk A, 1 untuk B, dst) serta penjelasan singkat (explanation).
2. Buat tepat ${esaiCount} soal Esai/Uraian (type: "esai") yang menguji pemahaman atau penalaran. Untuk soal esai, set options ke array kosong [], correctAnswerIndex ke 0, dan isi essayRubric dengan kunci/rubrik penilaian singkat.
3. Setiap soal memiliki poin (points): misal 10 untuk PG dan 20 untuk Esai.
4. Pastikan seluruh soal akurat dan bersumber dari bahan ajar di atas. Gunakan bahasa Indonesia yang jelas.`;

      const response = await generateContentWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    type: { type: Type.STRING, description: 'Harus "pg" atau "esai"' },
                    question: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctAnswerIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                    essayRubric: { type: Type.STRING },
                    points: { type: Type.INTEGER },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = parseGeminiJson<{ questions?: Array<Record<string, unknown>> }>(response.text);
      const rawQuestions = Array.isArray(parsed.questions) ? parsed.questions : [];
      const questions: QuizQuestionRecord[] = rawQuestions.map((q: Record<string, unknown>, idx: number) => {
        const isEssay = String(q.type || '').toLowerCase() === 'esai';
        const opts = Array.isArray(q.options) ? q.options.map((o) => String(o || '').trim()).filter(Boolean) : [];
        return {
          id: `q_${Date.now().toString(36)}_${idx}`,
          type: isEssay ? 'esai' : 'pg',
          question: String(q.question || '').trim(),
          options: isEssay ? [] : opts.length >= 2 ? opts : ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'],
          correctAnswerIndex: isEssay ? 0 : Math.max(0, Math.min((opts.length || 4) - 1, Number(q.correctAnswerIndex) || 0)),
          explanation: String(q.explanation || '').trim(),
          essayRubric: String(q.essayRubric || '').trim(),
          points: Number(q.points) > 0 ? Number(q.points) : isEssay ? 20 : 10,
        };
      });

      res.json({ questions });
    } catch (err) {
      const formatted = formatGeminiError(err, 'Gagal membuat soal kuis dengan Gemini AI.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Generator Bank Soal CBT HTML Standalone (PG Tunggal, PG Kompleks, Menjodohkan, Benar/Salah)
  const handleGenerateCbtQuiz = async (req: express.Request, res: express.Response) => {
    try {
      const ai = getGenAI();
      const {
        materiText = '',
        judul = '',
        mapel = '',
        kelas = '',
        pertemuanJp = '',
        tp = '',
        jumlahPgTunggal = 15,
        jumlahPgKompleks = 5,
        jumlahMenjodohkan = 2,
        jumlahBenarSalah = 3,
        tingkatKesulitan = 'Campuran (LOTS & HOTS)',
      } = req.body || {};

      if (!String(materiText).trim()) {
        res.status(400).json({ error: 'Teks bahan ajar mendalam tidak boleh kosong.' });
        return;
      }

      const cntPg = Math.max(0, Math.min(30, Number(jumlahPgTunggal) || 0));
      const cntPgk = Math.max(0, Math.min(15, Number(jumlahPgKompleks) || 0));
      const cntMatch = Math.max(0, Math.min(10, Number(jumlahMenjodohkan) || 0));
      const cntBs = Math.max(0, Math.min(15, Number(jumlahBenarSalah) || 0));
      const total = cntPg + cntPgk + cntMatch + cntBs;

      if (total === 0) {
        res.status(400).json({ error: 'Minimal harus ada 1 soal untuk dibuat.' });
        return;
      }

      const cbtItemSchema = {
        type: Type.OBJECT,
        properties: {
          tipe: {
            type: Type.STRING,
            description: '"pg_tunggal" | "pg_kompleks" | "menjodohkan" | "benar_salah"',
          },
          stimulus: { type: Type.STRING },
          pertanyaan: { type: Type.STRING },
          opsi: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                teks: { type: Type.STRING },
              },
              required: ['id', 'teks'],
            },
          },
          kunciTunggal: { type: Type.STRING },
          kunciKompleks: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          pasangan: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                kiri: { type: Type.STRING },
                kunciKanan: { type: Type.STRING },
              },
              required: ['id', 'kiri', 'kunciKanan'],
            },
          },
          pilihanKanan: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                teks: { type: Type.STRING },
              },
              required: ['id', 'teks'],
            },
          },
          pembahasan: { type: Type.STRING },
        },
        required: ['tipe', 'stimulus', 'pertanyaan', 'pembahasan'],
      };

      const runCbtBatch = async (counts: {
        pg: number;
        pgk: number;
        match: number;
        bs: number;
      }): Promise<Array<Record<string, unknown>>> => {
        const batchTotal = counts.pg + counts.pgk + counts.match + counts.bs;
        if (batchTotal <= 0) return [];
        const compLines: string[] = [];
        if (counts.pg > 0) {
          compLines.push(
            `- ${counts.pg} soal bertipe "pg_tunggal" (Pilihan Ganda Tunggal, tepat 5 opsi A..E pada "opsi"). Isi "kunciTunggal" dengan tepat satu huruf ("A".."E").`
          );
        }
        if (counts.pgk > 0) {
          compLines.push(
            `- ${counts.pgk} soal bertipe "pg_kompleks" (Pilihan Ganda Kompleks, tepat 5 opsi A..E pada "opsi", 2-4 jawaban benar). Akhiri pertanyaan dengan "(Pilih lebih dari satu jawaban yang benar)". Isi "kunciKompleks" dengan array huruf benar.`
          );
        }
        if (counts.match > 0) {
          compLines.push(
            `- ${counts.match} soal bertipe "menjodohkan" (4 pasangan P1..P4 di "pasangan" dan 4 "pilihanKanan" A..D yang urutannya diacak).`
          );
        }
        if (counts.bs > 0) {
          compLines.push(
            `- ${counts.bs} soal bertipe "benar_salah". Awali "pertanyaan" dengan "Tentukan apakah pernyataan berikut BENAR atau SALAH:" dan isi "kunciTunggal" dengan "BENAR" atau "SALAH".`
          );
        }

        const prompt = `Anda adalah guru profesional Madrasah Aliyah dan penyusun soal Asesmen Formatif CBT berbasis HOTS, pemahaman mendalam, dan literasi numerasi.
Buatlah tepat ${batchTotal} butir soal LENGKAP dan BERKUALITAS berdasarkan BAHAN AJAR MENDALAM berikut.

IDENTITAS UJIAN:
- Judul / Topik Materi: ${judul || 'Asesmen Formatif Materi'}
- Mata Pelajaran: ${mapel || '-'}
- Kelas / Fase: ${kelas || '-'}
- Pertemuan & Alokasi JP: ${pertemuanJp || '-'}
- Tujuan Pembelajaran (TP): ${tp || '-'}
- Tingkat Kesulitan: ${tingkatKesulitan}

BAHAN AJAR MENDALAM (SUMBER UTAMA MATERI JP INI):
${String(materiText).slice(0, 16000)}

KOMPOSISI WAJIB (${batchTotal} SOAL):
${compLines.join('\n')}

ATURAN WAJIB:
- Seluruh soal wajib berisi teks pertanyaan, stimulus, opsi/pasangan, kunci jawaban, dan pembahasan yang lengkap dan nyata sesuai bahan ajar di atas (jangan pernah mengembalikan soal kosong/placeholder).
- Gunakan atribut kutip tunggal pada HTML di dalam teks seperti <span class='arab-text font-bold text-slate-900 mx-1'>...</span> atau <table class='w-full text-xs border-collapse border border-slate-300 mt-2'>...</table>.
- Jika materi melibatkan teks Arab/dalil/kosakata Arab, sertakan harakat lengkap.`;

        const response = await generateContentWithRetry(ai, {
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                bankSoal: {
                  type: Type.ARRAY,
                  items: cbtItemSchema,
                },
              },
              required: ['bankSoal'],
            },
          },
        });

        const parsed = parseGeminiJson<{ bankSoal?: Array<Record<string, unknown>> }>(response.text);
        return Array.isArray(parsed.bankSoal) ? parsed.bankSoal : [];
      };

      let rawItems: Array<Record<string, unknown>> = [];
      if (total > 7) {
        const batches: Array<{ pg: number; pgk: number; match: number; bs: number }> = [];
        let remainingPg = cntPg;
        while (remainingPg > 0) {
          const take = Math.min(5, remainingPg);
          batches.push({ pg: take, pgk: 0, match: 0, bs: 0 });
          remainingPg -= take;
        }
        if (cntPgk + cntMatch + cntBs > 0) {
          batches.push({ pg: 0, pgk: cntPgk, match: cntMatch, bs: cntBs });
        }
        const results = await Promise.all(batches.map((b) => runCbtBatch(b)));
        rawItems = results.flat();
      } else {
        rawItems = await runCbtBatch({ pg: cntPg, pgk: cntPgk, match: cntMatch, bs: cntBs });
      }

      if (rawItems.length === 0) {
        res.status(500).json({ error: 'AI tidak mengembalikan daftar soal CBT. Silakan coba lagi.' });
        return;
      }

      const LETTERS = ['A', 'B', 'C', 'D', 'E'];
      const bankSoal = rawItems.map((item: Record<string, unknown>, idx: number) => {
        const rawTipe = String(item.tipe || 'pg_tunggal').toLowerCase().trim();
        const stimulus = String(item.stimulus || '').trim();
        const pertanyaan = String(item.pertanyaan || `Pertanyaan nomor ${idx + 1}`).trim();
        const pembahasan = String(item.pembahasan || 'Pembahasan merujuk pada materi bahan ajar.').trim();

        if (rawTipe === 'pg_kompleks') {
          const rawOpts = Array.isArray(item.opsi) ? item.opsi : [];
          const opsi = (rawOpts.length >= 2 ? rawOpts : ['A', 'B', 'C', 'D', 'E'].map((l) => ({ id: l, teks: `Pernyataan ${l}` })))
            .slice(0, 5)
            .map((o: unknown, oi: number) => {
              const obj = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
              return {
                id: LETTERS[oi] || String(obj.id || LETTERS[oi]).toUpperCase().charAt(0),
                teks: String(obj.teks || (typeof o === 'string' ? o : '') || `Pernyataan ${LETTERS[oi]}`).trim(),
              };
            });
          const validIds = new Set(opsi.map((o) => o.id));
          const rawKunci = Array.isArray(item.kunciKompleks)
            ? item.kunciKompleks.map((k) => String(k).trim().toUpperCase().charAt(0)).filter((k) => validIds.has(k))
            : [];
          const kunci = rawKunci.length > 0 ? Array.from(new Set(rawKunci)) : [opsi[0].id, opsi[1]?.id || opsi[0].id];
          return {
            nomor: idx + 1,
            tipe: 'pg_kompleks',
            stimulus,
            pertanyaan,
            opsi,
            kunci,
            pembahasan,
          };
        }

        if (rawTipe === 'menjodohkan') {
          const rawKanan = Array.isArray(item.pilihanKanan) ? item.pilihanKanan : [];
          const pilihanKanan = (rawKanan.length >= 2 ? rawKanan : ['A', 'B', 'C', 'D'].map((l) => ({ id: l, teks: `Pasangan ${l}` })))
            .slice(0, 6)
            .map((pk: unknown, pi: number) => {
              const obj = (pk && typeof pk === 'object' ? pk : {}) as Record<string, unknown>;
              return {
                id: LETTERS[pi] || 'A',
                teks: String(obj.teks || (typeof pk === 'string' ? pk : '') || `Pilihan ${LETTERS[pi]}`).trim(),
              };
            });
          const validKananIds = new Set(pilihanKanan.map((p) => p.id));
          const rawPas = Array.isArray(item.pasangan) ? item.pasangan : [];
          const pasangan = (rawPas.length >= 2 ? rawPas : pilihanKanan.map((pk, pi) => ({ id: `P${pi + 1}`, kiri: `${pi + 1}. Item ${pi + 1}`, kunciKanan: pk.id })))
            .slice(0, 6)
            .map((p: unknown, pi: number) => {
              const obj = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
              const kId = String(obj.kunciKanan || '').trim().toUpperCase().charAt(0);
              return {
                id: `P${pi + 1}`,
                kiri: String(obj.kiri || `${pi + 1}. Pernyataan ${pi + 1}`).trim(),
                kunciKanan: validKananIds.has(kId) ? kId : pilihanKanan[pi % pilihanKanan.length].id,
              };
            });
          return {
            nomor: idx + 1,
            tipe: 'menjodohkan',
            stimulus,
            pertanyaan,
            pasangan,
            pilihanKanan,
            pembahasan,
          };
        }

        if (rawTipe === 'benar_salah') {
          const rawKunci = String(item.kunciTunggal || 'BENAR').trim().toUpperCase();
          const kunci = rawKunci.includes('SALAH') ? 'SALAH' : 'BENAR';
          return {
            nomor: idx + 1,
            tipe: 'benar_salah',
            stimulus,
            pertanyaan,
            kunci,
            pembahasan,
          };
        }

        const rawOpts = Array.isArray(item.opsi) ? item.opsi : [];
        const opsi = (rawOpts.length >= 2 ? rawOpts : ['A', 'B', 'C', 'D', 'E'].map((l) => ({ id: l, teks: `Opsi ${l}` })))
          .slice(0, 5)
          .map((o: unknown, oi: number) => {
            const obj = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
            return {
              id: LETTERS[oi] || String(obj.id || LETTERS[oi]).toUpperCase().charAt(0),
              teks: String(obj.teks || (typeof o === 'string' ? o : '') || `Pilihan ${LETTERS[oi]}`).trim(),
            };
          });
        const validIds = new Set(opsi.map((o) => o.id));
        const rawKey = String(item.kunciTunggal || 'A').trim().toUpperCase().charAt(0);
        const kunci = validIds.has(rawKey) ? rawKey : opsi[0].id;
        return {
          nomor: idx + 1,
          tipe: 'pg_tunggal',
          stimulus,
          pertanyaan,
          opsi,
          kunci,
          pembahasan,
        };
      });

      res.json({ bankSoal });
    } catch (err) {
      const formatted = formatGeminiError(err, 'Gagal membuat soal CBT HTML dengan Gemini AI.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  };

  app.post('/api/generate-cbt-quiz', handleGenerateCbtQuiz);

  // Generator Media Pembelajaran Interaktif (JSON Presentasi PowerPoint HTML5/JS)
  app.post('/api/generate-media', async (req, res) => {
    try {
      const ai = getGenAI();
      const {
        materiText = '',
        judul = '',
        mapel = '',
        kelas = '',
        tp = '',
        kbc = '',
        jenisMedia = 'slide-presentasi',
        jumlahSlide = 8,
      } = req.body || {};

      if (!String(materiText).trim()) {
        res.status(400).json({ error: 'Teks bahan ajar mendalam tidak boleh kosong.' });
        return;
      }

      const slideTarget = Math.max(4, Math.min(16, Number(jumlahSlide) || 8));
      const jenisDescMap: Record<string, string> = {
        'slide-presentasi': 'Slide Presentasi PowerPoint Interaktif HTML5/JS untuk Proyektor Kelas',
        'peta-konsep': 'Peta Konsep & Diagram Alur Pemahaman Bertahap',
        'kartu-ajar': 'Kartu Ajar Interaktif & Flashcard Konsep',
        'studi-kasus': 'Media Studi Kasus, Perbandingan & Diskusi Kelompok',
      };

      const prompt = `Anda adalah desainer media presentasi PowerPoint HTML5/JavaScript untuk Madrasah Aliyah berbasis Pembelajaran Mendalam dan Kurikulum Berbasis Cinta (KBC).
Ubah BAHAN AJAR MENDALAM di bawah ini menjadi objek JSON presentasi PowerPoint yang runtut, interaktif, visual, dan siap dijalankan langsung di pemutar slide HTML5.

IDENTITAS MEDIA:
- Judul Media: ${judul || 'Media Pembelajaran'}
- Jenis Media: ${jenisDescMap[String(jenisMedia)] || jenisMedia}
- Mata Pelajaran: ${mapel || '-'}
- Kelas: ${kelas || '-'}
- Tujuan Pembelajaran: ${tp || '-'}
- Tema KBC: ${kbc || '-'}
- Target Jumlah Slide: ${slideTarget}

BAHAN AJAR MENDALAM:
${String(materiText).slice(0, 18000)}

INSTRUKSI PENYUSUNAN SLIDE POWERPOINT:
1. Susun tepat ${slideTarget} slide yang runtut: Slide 1 pembuka & pemantik, tujuan belajar, konsep kunci, uraian inti, bagan alur/langkah proses (gunakan layout "alur" + isi diagramLangkah), perbandingan dua konsep jika relevan (gunakan layout "perbandingan" + isi perbandingan), contoh penerapan/kartu grid (layout "kartu-grid"), integrasi nilai KBC, kuis cepat/cek pemahaman (layout "kuis" + jawabanInteraktif), hingga refleksi & rangkuman.
2. Pilih tema warna: salah satu dari "zamrud", "biru", "emas", "gelap" (rekomendasi default "zamrud").
3. Pada setiap slide wajib mengisi:
   - judulSlide: judul singkat, kuat & menarik untuk layar proyektor (maks 10 kata)
   - tipe: pilih salah satu dari "pembuka", "tujuan", "konsep", "uraian", "contoh", "visual", "kbc", "kuis-cepat", "refleksi", "rangkuman"
   - layout: pilih salah satu dari "pembuka", "standar", "kartu-grid", "alur", "perbandingan", "kuis"
   - ringkasan: narasi singkat 1-3 kalimat yang tajam & ramah layar proyektor
   - poinUtama: array 3-5 poin ringkas padat (akan muncul bertahap per klik seperti animasi PowerPoint)
   - diagramLangkah: array langkah berurutan jika layout="alur" (contoh: ["1. Amati masalah", "2. Analisis konsep", "3. Simpulkan"]), atau array kosong [] jika bukan layout alur
   - perbandingan: jika layout="perbandingan" isi { judulKiri, isiKiri (array string), judulKanan, isiKanan (array string) }; jika bukan layout perbandingan isi { judulKiri: "", isiKiri: [], judulKanan: "", isiKanan: [] }
   - visualIde: ide konkret bagan/diagram/ilustrasi untuk slide ini
   - catatanGuru: panduan lisan (Speaker Notes) bagi guru saat menayangkan slide ini
   - pertanyaanInteraktif: 1 pertanyaan diskusi/kuis singkat untuk kelas
   - jawabanInteraktif: kunci/arah jawaban untuk ditampilkan guru saat tombol "Tampilkan Jawaban" diklik
4. Isi pula tujuanPembelajaran, integrasiKbc, aktivitasKelas, dan glosarium istilah kunci. Gunakan bahasa Indonesia yang jelas dan baku.`;

      const response = await generateContentWithRetry(ai, {
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              judul: { type: Type.STRING },
              subjudul: { type: Type.STRING },
              tema: { type: Type.STRING, description: 'zamrud, biru, emas, atau gelap' },
              tujuanPembelajaran: { type: Type.STRING },
              integrasiKbc: { type: Type.STRING },
              aktivitasKelas: { type: Type.STRING },
              glosarium: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    istilah: { type: Type.STRING },
                    makna: { type: Type.STRING },
                  },
                },
              },
              slides: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    judulSlide: { type: Type.STRING },
                    tipe: { type: Type.STRING },
                    layout: {
                      type: Type.STRING,
                      description: 'pembuka, standar, kartu-grid, alur, perbandingan, atau kuis',
                    },
                    ringkasan: { type: Type.STRING },
                    poinUtama: { type: Type.ARRAY, items: { type: Type.STRING } },
                    diagramLangkah: { type: Type.ARRAY, items: { type: Type.STRING } },
                    perbandingan: {
                      type: Type.OBJECT,
                      properties: {
                        judulKiri: { type: Type.STRING },
                        isiKiri: { type: Type.ARRAY, items: { type: Type.STRING } },
                        judulKanan: { type: Type.STRING },
                        isiKanan: { type: Type.ARRAY, items: { type: Type.STRING } },
                      },
                    },
                    visualIde: { type: Type.STRING },
                    catatanGuru: { type: Type.STRING },
                    pertanyaanInteraktif: { type: Type.STRING },
                    jawabanInteraktif: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = parseGeminiJson<Record<string, unknown>>(response.text);
      res.json({ media: parsed });
    } catch (err) {
      const formatted = formatGeminiError(err, 'Gagal menyusun media pembelajaran dengan Gemini AI.');
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Publikasikan Kuis & Hasilkan Kode Akses Unik
  app.post('/api/quizzes', (req, res) => {
    try {
      const store = ensureDataStore();
      const body = req.body || {};
      const requestedCode = String(body.code || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const code = requestedCode && store[requestedCode] ? requestedCode : requestedCode || generateAccessCode(store);
      const existing = store[code];
      const now = new Date().toISOString();

      const questions: QuizQuestionRecord[] = Array.isArray(body.questions) ? body.questions : [];
      if (!questions.length) {
        res.status(400).json({ error: 'Minimal harus ada 1 soal sebelum mempublikasikan kuis.' });
        return;
      }

      const record: PublishedQuizRecord = {
        code,
        id: String(body.id || existing?.id || code),
        judul: String(body.judul || 'Kuis Interaktif').trim(),
        mapel: String(body.mapel || '').trim(),
        kelasId: String(body.kelasId || '').trim(),
        kelasLabel: String(body.kelasLabel || '').trim(),
        tpKey: String(body.tpKey || '').trim(),
        tpLabel: String(body.tpLabel || '').trim(),
        durationMinutes: Math.max(5, Number(body.durationMinutes) || 30),
        isOpen: body.isOpen !== false,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
        questions,
        roster: Array.isArray(body.roster) ? body.roster : existing?.roster || [],
        submissions: existing?.submissions || [],
      };

      store[code] = record;
      saveQuizzesStore(store);

      res.json({
        code: record.code,
        isOpen: record.isOpen,
        updatedAt: record.updatedAt,
        submissionCount: record.submissions.length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mempublikasikan kuis.';
      res.status(500).json({ error: message });
    }
  });

  // Ambil Kuis untuk Siswa (tanpa kunci jawaban PG)
  app.get('/api/quizzes/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const store = ensureDataStore();
    const quiz = store[code];
    if (!quiz) {
      res.status(404).json({ error: `Kuis dengan kode "${code}" tidak ditemukan.` });
      return;
    }
    if (!quiz.isOpen) {
      res.status(403).json({ error: 'Kuis ini sedang ditutup oleh guru.' });
      return;
    }

    res.json({
      code: quiz.code,
      judul: quiz.judul,
      mapel: quiz.mapel,
      kelasId: quiz.kelasId,
      kelasLabel: quiz.kelasLabel,
      tpLabel: quiz.tpLabel,
      durationMinutes: quiz.durationMinutes,
      roster: quiz.roster || [],
      questions: quiz.questions.map((q) => ({
        id: q.id,
        type: q.type,
        question: q.question,
        options: q.options,
        points: q.points,
      })),
    });
  });

  // Siswa Mengirim Jawaban Kuis
  app.post('/api/quizzes/:code/submit', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const store = ensureDataStore();
    const quiz = store[code];
    if (!quiz) {
      res.status(404).json({ error: `Kuis dengan kode "${code}" tidak ditemukan.` });
      return;
    }
    if (!quiz.isOpen) {
      res.status(403).json({ error: 'Kuis sudah ditutup. Jawaban tidak dapat dikirim.' });
      return;
    }

    const body = req.body || {};
    const studentName = String(body.studentName || '').trim();
    const nisn = String(body.nisn || '').trim();
    const studentId = body.studentId ? String(body.studentId) : undefined;
    const kelasLabel = String(body.kelasLabel || quiz.kelasLabel || '').trim();
    const answers = body.answers && typeof body.answers === 'object' ? body.answers : {};

    if (!studentName) {
      res.status(400).json({ error: 'Nama lengkap siswa wajib diisi.' });
      return;
    }

    const calc = computeSubmissionScores(quiz, answers);
    const submission: QuizSubmissionRecord = {
      id: `sub_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      submittedAt: new Date().toISOString(),
      studentId,
      nisn,
      studentName,
      kelasLabel,
      answers,
      pgCorrect: calc.pgCorrect,
      pgTotal: calc.pgTotal,
      pgScore: calc.pgScore,
      essayScores: calc.essayScores,
      totalScore: calc.totalScore,
      status: calc.status,
    };

    quiz.submissions.push(submission);
    saveQuizzesStore(store);

    const review = quiz.questions.map((q) => ({
      id: q.id,
      type: q.type,
      question: q.question,
      options: q.options,
      studentAnswer: answers[q.id] ?? null,
      correctAnswerIndex: q.type === 'pg' ? q.correctAnswerIndex : null,
      isCorrect: q.type === 'pg' ? Number(answers[q.id]) === Number(q.correctAnswerIndex) : null,
      explanation: q.explanation,
    }));

    res.json({
      submission,
      hasEssay: quiz.questions.some((q) => q.type === 'esai'),
      review,
    });
  });

  // Guru Mengambil Rekap Skor Otomatis
  app.get('/api/quizzes/:code/results', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const store = ensureDataStore();
    const quiz = store[code];
    if (!quiz) {
      res.status(404).json({ error: 'Kuis belum dipublikasikan ke server.' });
      return;
    }
    res.json({
      code: quiz.code,
      isOpen: quiz.isOpen,
      submissions: quiz.submissions || [],
    });
  });

  // Guru Menilai Jawaban Esai Siswa
  app.patch('/api/quizzes/:code/submissions/:subId', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const subId = String(req.params.subId || '');
    const store = ensureDataStore();
    const quiz = store[code];
    if (!quiz) {
      res.status(404).json({ error: 'Kuis tidak ditemukan.' });
      return;
    }
    const sub = quiz.submissions.find((s) => s.id === subId);
    if (!sub) {
      res.status(404).json({ error: 'Data pengiriman siswa tidak ditemukan.' });
      return;
    }
    const essayScoresInput = req.body?.essayScores || {};
    const calc = computeSubmissionScores(quiz, sub.answers, essayScoresInput);
    sub.essayScores = calc.essayScores;
    sub.totalScore = calc.totalScore;
    sub.status = calc.status;
    saveQuizzesStore(store);
    res.json({ submission: sub });
  });

  // Buka / Tutup Link Kuis
  app.patch('/api/quizzes/:code/status', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const store = ensureDataStore();
    const quiz = store[code];
    if (!quiz) {
      res.status(404).json({ error: 'Kuis tidak ditemukan.' });
      return;
    }
    quiz.isOpen = Boolean(req.body?.isOpen);
    quiz.updatedAt = new Date().toISOString();
    saveQuizzesStore(store);
    res.json({ code: quiz.code, isOpen: quiz.isOpen });
  });

  app.delete('/api/quizzes/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const store = ensureDataStore();
    if (store[code]) {
      delete store[code];
      saveQuizzesStore(store);
    }
    res.json({ deleted: true });
  });

  // Master Data Kelas & Siswa Terpusat Sekolah (dipakai bersama oleh semua mapel & guru)
  app.get('/api/master-students', (_req, res) => {
    try {
      const store = readMasterStudentsStore();
      res.json(store);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membaca master data siswa.';
      res.status(500).json({ error: message });
    }
  });

  const handleSaveMasterStudents = (req: express.Request, res: express.Response) => {
    try {
      const body = req.body || {};
      const rawClasses = Array.isArray(body.classes) ? body.classes : [];
      const rawStudents = Array.isArray(body.students) ? body.students : [];
      const rawDeleted = Array.isArray(body.deletedStudentIds) ? body.deletedStudentIds : [];

      const classes: MasterClassRecord[] = rawClasses
        .filter((c: unknown): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c: Record<string, unknown>, idx: number) => {
          const t = String(c.tingkat || '10');
          return {
            id: String(c.id || `kls_${idx}`).slice(0, 80),
            tingkat: (t === '11' || t === '12' ? t : '10') as '10' | '11' | '12',
            nama: String(c.nama || `Kelas ${idx + 1}`).trim().slice(0, 80),
            jurusan: String(c.jurusan || 'Umum').trim().slice(0, 60),
            waliKelas: c.waliKelas ? String(c.waliKelas).trim().slice(0, 100) : '',
          };
        });

      const students: MasterStudentRecord[] = rawStudents
        .filter((s: unknown): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s: Record<string, unknown>, idx: number) => ({
          id: String(s.id || `std_${idx}`).slice(0, 80),
          nisn: String(s.nisn || '').trim().slice(0, 40),
          nama: String(s.nama || '').trim().slice(0, 140),
          jk: (s.jk === 'P' ? 'P' : 'L') as 'L' | 'P',
          kelasId: String(s.kelasId || classes[0]?.id || 'kls_10_a').slice(0, 80),
          status: (s.status === 'nonaktif' ? 'nonaktif' : 'aktif') as 'aktif' | 'nonaktif',
        }))
        .filter((s: MasterStudentRecord) => s.nama.length > 0);

      const deletedStudentIds: string[] = Array.from(
        new Set<string>(rawDeleted.map((id: unknown) => String(id || '').trim()).filter(Boolean))
      ).slice(-1000);

      const store: MasterStudentsStore = {
        classes,
        students,
        deletedStudentIds,
        adminLockedForTeachers: Boolean(body.adminLockedForTeachers),
        updatedAt: new Date().toISOString(),
      };

      saveMasterStudentsStore(store);
      res.json(store);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menyimpan master data siswa.';
      res.status(500).json({ error: message });
    }
  };

  app.post('/api/master-students', handleSaveMasterStudents);
  app.put('/api/master-students', handleSaveMasterStudents);

  // Penyimpanan persisten Kuis CBT HTML Generator (terjaga lintas menu & sesi)
  app.get('/api/cbt-quizzes', (_req, res) => {
    try {
      res.json(readCbtQuizzesStore());
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membaca data kuis CBT.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/cbt-quizzes', (req, res) => {
    try {
      const body = req.body || {};
      const incomingItems = Array.isArray(body.items) ? body.items : [];
      const incomingDeleted = Array.isArray(body.deletedIds) ? body.deletedIds.map(String) : [];
      const current = readCbtQuizzesStore();
      const deletedSet = new Set<string>([...current.deletedIds, ...incomingDeleted]);

      const mergedMap = new Map<string, Record<string, unknown>>();
      for (const item of incomingItems) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const id = String(rec.id || '').trim();
        if (!id || !Array.isArray(rec.bankSoal)) continue;
        deletedSet.delete(id);
        mergedMap.set(id, rec);
      }
      for (const item of current.items) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const id = String(rec.id || '').trim();
        if (!id || deletedSet.has(id) || !Array.isArray(rec.bankSoal)) continue;
        if (!mergedMap.has(id)) {
          mergedMap.set(id, rec);
        } else {
          const existing = mergedMap.get(id)!;
          const existingTs = Date.parse(String(existing.updatedAt || '')) || 0;
          const curTs = Date.parse(String(rec.updatedAt || '')) || 0;
          if (curTs > existingTs) {
            mergedMap.set(id, rec);
          }
        }
      }

      const items = Array.from(mergedMap.values()).sort((a, b) => {
        const ta = Date.parse(String(a.updatedAt || a.createdAt || '')) || 0;
        const tb = Date.parse(String(b.updatedAt || b.createdAt || '')) || 0;
        return tb - ta;
      });

      const store: CbtQuizzesStore = {
        items,
        deletedIds: Array.from(deletedSet).slice(-500),
        updatedAt: new Date().toISOString(),
      };
      saveCbtQuizzesStore(store);
      res.json(store);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menyimpan data kuis CBT.';
      res.status(500).json({ error: message });
    }
  });

  app.delete('/api/cbt-quizzes/:id', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const current = readCbtQuizzesStore();
      const items = current.items.filter((it) => String((it as Record<string, unknown>)?.id || '') !== id);
      const deletedIds = Array.from(new Set([...current.deletedIds, id])).slice(-500);
      const store: CbtQuizzesStore = {
        items,
        deletedIds,
        updatedAt: new Date().toISOString(),
      };
      saveCbtQuizzesStore(store);
      res.json(store);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menghapus kuis CBT.';
      res.status(500).json({ error: message });
    }
  });

  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `Endpoint API tidak ditemukan: ${req.method} ${req.originalUrl}`,
    });
  });

  return app;
}

let cachedApiApp: express.Express | null = null;
export function getApiApp(): express.Express {
  if (!cachedApiApp) {
    cachedApiApp = createApiApp();
  }
  return cachedApiApp;
}

async function startServer() {
  const app = getApiApp();

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vitePromise = createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server berjalan pada http://0.0.0.0:${PORT}`);
    });
    await vitePromise;
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server berjalan pada http://0.0.0.0:${PORT}`);
    });
  }
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isDirectRun = !IS_VERCEL && entryPath === path.resolve(__filename);

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Gagal menjalankan server:', err);
    process.exit(1);
  });
}
