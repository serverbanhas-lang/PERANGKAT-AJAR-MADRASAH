import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Check,
  ClipboardPaste,
  Cloud,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCode2,
  FileText,
  Globe,
  Lock,
  LogIn,
  LogOut,
  Maximize2,
  MonitorCheck,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  buildQuizExternalPrompt,
  buildQuizGeminiCanvasPrompt,
  copyTextToClipboard,
  createEmptyGradeRow,
  createUid,
  DEFAULT_WEIGHTS,
  getActiveMapelList,
  getAdminGuruState,
  getAppApi,
  getBahanAjarSources,
  getDynamicTPs,
  getLegacyState,
  getPreferredKelasId,
  getStudentsByKelas,
  parseImportedQuizJson,
  subscribeCbtQuizzes,
  subscribeMasterStudents,
  syncCbtQuizzesWithCloud,
  syncCbtQuizzesWithServer,
  updateAdminGuruState,
} from './bridge';
import type { BahanAjarSource } from './bridge';
import {
  auth,
  signInCbtCloudWithGoogle,
  signOutCbtCloud,
  subscribeCbtCloudAuth,
} from './cbtCloudStore';
import {
  buildCbtBankSoalJsonPrompt,
  buildCbtStandaloneHtml,
  parseCbtBankSoalJson,
  type CbtBankSoalItem,
} from './cbtHtmlTemplate';
import { StudentQuizView } from './StudentQuizView';
import type { CbtQuizRecord, QuizItem, QuizQuestion, QuizSubmission } from '../types/adminGuru';

function formatPertemuanJpLabel(src?: BahanAjarSource): string {
  if (!src) return 'Pertemuan 1 (2 JP)';
  return `Pertemuan ${src.meetingNumber} (Semester ${src.smt} · ${src.jp} JP)`;
}

const SAMPLE_QUIZ_JSON = `{
  "judul": "Kuis Pemahaman Materi",
  "questions": [
    {
      "type": "pg",
      "question": "Apa tujuan utama mempelajari materi ini dalam kehidupan sehari-hari?",
      "options": [
        "Memahami konsep secara mendalam dan mengamalkannya",
        "Menghafal istilah tanpa memahami maknanya",
        "Mengabaikan nilai akhlak dalam belajar",
        "Menyalin catatan tanpa berdiskusi"
      ],
      "correctAnswerIndex": 0,
      "explanation": "Pembelajaran mendalam menekankan pemahaman konsep dan pengamalan nyata.",
      "essayRubric": "",
      "points": 10
    },
    {
      "type": "esai",
      "question": "Jelaskan satu contoh penerapan materi ini di lingkungan madrasah beserta alasannya!",
      "options": [],
      "correctAnswerIndex": 0,
      "explanation": "",
      "essayRubric": "Menyebutkan contoh konkret (10 poin) dan alasan yang logis sesuai materi (10 poin).",
      "points": 20
    }
  ]
}`;

export const KuisInteraktifView: React.FC = () => {
  const [adminState, setAdminState] = useState(() => getAdminGuruState());
  const [dbTick, setDbTick] = useState(0);
  const legacy = useMemo(() => {
    void dbTick;
    return getLegacyState();
  }, [dbTick]);
  const api = getAppApi();

  const bahanSources = useMemo(() => getBahanAjarSources(legacy), [legacy]);
  const dynamicTPs = useMemo(() => getDynamicTPs(legacy), [legacy]);
  const mapelList = useMemo(() => getActiveMapelList(legacy), [legacy]);

  const [selectedQuizId, setSelectedQuizId] = useState<string>(adminState.quizzes[0]?.id || '');

  // Generator & Config form state
  const [selectedUnitId, setSelectedUnitId] = useState<string>(bahanSources[0]?.unitId || '');
  const [customMateriText, setCustomMateriText] = useState<string>(
    bahanSources[0]?.plainText || ''
  );
  const [judulKuis, setJudulKuis] = useState<string>(
    bahanSources[0] ? `Kuis: ${bahanSources[0].judul}` : 'Kuis Pemahaman Materi'
  );
  const [selectedKelasId, setSelectedKelasId] = useState<string>(() =>
    getPreferredKelasId(adminState.classes)
  );
  useEffect(() => {
    return subscribeMasterStudents(() => setAdminState(getAdminGuruState()));
  }, []);
  const [selectedMapel, setSelectedMapel] = useState<string>(
    mapelList[0] || 'Mata Pelajaran Utama'
  );
  useEffect(() => {
    const activeMapelFromLegacy = String(legacy?.identitas?.mapel || '').trim();
    if (activeMapelFromLegacy && !mapelList.includes(selectedMapel)) {
      setSelectedMapel(activeMapelFromLegacy);
    }
  }, [legacy?.identitas?.mapel, mapelList, selectedMapel]);
  useEffect(() => {
    if (bahanSources.length > 0 && !bahanSources.some((b) => b.unitId === selectedUnitId)) {
      const first = bahanSources[0];
      setSelectedUnitId(first.unitId);
      setCustomMateriText(first.plainText);
      setJudulKuis(`Kuis: ${first.judul}`);
      setPertemuanJpLabel(formatPertemuanJpLabel(first));
    }
  }, [bahanSources, selectedUnitId]);
  const [selectedTpKey, setSelectedTpKey] = useState<string>(dynamicTPs[0]?.key || 'tp1');
  const [pertemuanJpLabel, setPertemuanJpLabel] = useState<string>(() =>
    formatPertemuanJpLabel(bahanSources[0])
  );
  const [jumlahPG, setJumlahPG] = useState<number>(5);
  const [jumlahEsai, setJumlahEsai] = useState<number>(2);
  const [kesulitan, setKesulitan] = useState<string>('Campuran (LOTS & HOTS)');
  const [durasi, setDurasi] = useState<number>(25);

  // Mode Input: AI Langsung vs Salin Prompt & Tempel JSON vs Salin Prompt CBT Gemini Canvas
  const [creatorMode, setCreatorMode] = useState<'ai' | 'prompt-json' | 'gemini-canvas'>('ai');
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [pastedJson, setPastedJson] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [showCanvasPromptPreview, setShowCanvasPromptPreview] = useState(false);
  const [includeRosterInCanvas, setIncludeRosterInCanvas] = useState(false);
  const [canvasPinGuru, setCanvasPinGuru] = useState('2026');
  const [canvasPgTunggal, setCanvasPgTunggal] = useState<number>(15);
  const [canvasPgKompleks, setCanvasPgKompleks] = useState<number>(5);
  const [canvasMenjodohkan, setCanvasMenjodohkan] = useState<number>(2);
  const [canvasBenarSalah, setCanvasBenarSalah] = useState<number>(3);

  // Generator Kuis CBT HTML (Kerangka Akidah/Madrasah 1-File HTML) - Tersimpan permanen di adminState.cbtQuizzes + localStorage + Server + Drive
  const [showCbtGenerator, setShowCbtGenerator] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem('ma_banu_hasyim_kuis_cbt_mode') === '1' ||
        sessionStorage.getItem('ma_banu_hasyim_kuis_cbt_mode') === '1'
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('ma_banu_hasyim_kuis_cbt_mode', showCbtGenerator ? '1' : '0');
      sessionStorage.setItem('ma_banu_hasyim_kuis_cbt_mode', showCbtGenerator ? '1' : '0');
    } catch {
      // ignore storage quota errors
    }
  }, [showCbtGenerator]);

  const [cloudUser, setCloudUser] = useState<User | null>(() => auth.currentUser);
  const [cloudSyncing, setCloudSyncing] = useState<boolean>(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [cloudLastSyncAt, setCloudLastSyncAt] = useState<string | null>(null);

  useEffect(() => {
    return subscribeCbtQuizzes(() => {
      setAdminState(getAdminGuruState());
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    syncCbtQuizzesWithServer().then(() => {
      if (!cancelled) {
        setAdminState(getAdminGuruState());
      }
    });
    const unsubAuth = subscribeCbtCloudAuth((user) => {
      if (cancelled) return;
      setCloudUser(user);
      if (user) {
        setCloudSyncing(true);
        setCloudSyncError(null);
        syncCbtQuizzesWithCloud(user.uid)
          .then(() => {
            if (cancelled) return;
            setAdminState(getAdminGuruState());
            setCloudLastSyncAt(
              new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
            );
          })
          .catch((err) => {
            if (cancelled) return;
            setCloudSyncError(
              err instanceof Error ? err.message : 'Gagal menyinkronkan Kuis CBT ke Cloud.'
            );
          })
          .finally(() => {
            if (!cancelled) setCloudSyncing(false);
          });
      }
    });
    return () => {
      cancelled = true;
      unsubAuth();
    };
  }, []);

  const handleCbtCloudSignIn = async () => {
    setCloudSyncError(null);
    setCloudSyncing(true);
    try {
      const user = await signInCbtCloudWithGoogle();
      setCloudUser(user);
      await syncCbtQuizzesWithCloud(user.uid);
      setAdminState(getAdminGuruState());
      setCloudLastSyncAt(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      );
      api?.toast(`Cloud CBT terhubung (${user.email || user.displayName || 'Google'}). Data tersinkron!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk ke akun Google Cloud CBT.';
      setCloudSyncError(msg);
      api?.toast(msg);
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleCbtCloudSyncNow = async () => {
    if (!cloudUser) {
      await handleCbtCloudSignIn();
      return;
    }
    setCloudSyncError(null);
    setCloudSyncing(true);
    try {
      const synced = await syncCbtQuizzesWithCloud(cloudUser.uid);
      setAdminState(getAdminGuruState());
      setCloudLastSyncAt(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      );
      api?.toast(`Sinkronisasi Cloud selesai (${synced.length} Kuis CBT tersimpan).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyinkronkan Kuis CBT ke Cloud.';
      setCloudSyncError(msg);
      api?.toast(msg);
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleCbtCloudSignOut = async () => {
    setCloudSyncError(null);
    try {
      await signOutCbtCloud();
      setCloudUser(null);
      setCloudLastSyncAt(null);
      api?.toast('Akun Cloud CBT dikeluarkan. Data lokal di peramban tetap tersimpan.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal keluar dari Cloud CBT.';
      setCloudSyncError(msg);
    }
  };

  const selectedSource = useMemo(
    () => bahanSources.find((b) => b.unitId === selectedUnitId),
    [bahanSources, selectedUnitId]
  );

  const normalizeMatchStr = (v?: string) =>
    String(v || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

  const savedCbtQuizzes: CbtQuizRecord[] = useMemo(
    () => (Array.isArray(adminState.cbtQuizzes) ? adminState.cbtQuizzes : []),
    [adminState.cbtQuizzes]
  );

  const activeMapelNorm = normalizeMatchStr(selectedMapel || legacy?.identitas?.mapel || '');

  const mapelCbtQuizzes: CbtQuizRecord[] = useMemo(() => {
    if (!activeMapelNorm) return savedCbtQuizzes;
    return savedCbtQuizzes.filter((c) => normalizeMatchStr(c.mapel) === activeMapelNorm);
  }, [activeMapelNorm, savedCbtQuizzes]);

  const doesQuizMatchUnit = (
    c: CbtQuizRecord,
    unitId: string,
    source?: BahanAjarSource
  ): boolean => {
    if (unitId) {
      if (c.unitId) return c.unitId === unitId;
      if (source) {
        return new RegExp(`\\bpertemuan\\s*${source.meetingNumber}\\b`, 'i').test(c.alokasiJp || '');
      }
      return false;
    }
    return !c.unitId;
  };

  const visibleCbtQuizzes: CbtQuizRecord[] = useMemo(
    () => mapelCbtQuizzes.filter((c) => doesQuizMatchUnit(c, selectedUnitId, selectedSource)),
    [mapelCbtQuizzes, selectedSource, selectedUnitId]
  );

  const countCbtForUnit = (b: BahanAjarSource) =>
    mapelCbtQuizzes.filter((c) => doesQuizMatchUnit(c, b.unitId, b)).length;

  const [selectedCbtId, setSelectedCbtId] = useState<string>('');
  const activeCbtQuiz: CbtQuizRecord | undefined = useMemo(
    () => visibleCbtQuizzes.find((c) => c.id === selectedCbtId) || visibleCbtQuizzes[0],
    [visibleCbtQuizzes, selectedCbtId]
  );
  const cbtBankSoal: CbtBankSoalItem[] = activeCbtQuiz?.bankSoal || [];

  useEffect(() => {
    if (visibleCbtQuizzes.length === 0) {
      if (selectedCbtId) setSelectedCbtId('');
      return;
    }
    if (!visibleCbtQuizzes.some((c) => c.id === selectedCbtId)) {
      setSelectedCbtId(visibleCbtQuizzes[0].id);
    }
  }, [visibleCbtQuizzes, selectedCbtId]);

  const [cbtElemen, setCbtElemen] = useState<string>(() => dynamicTPs[0]?.elemen || 'Materi Pokok');
  const [cbtPgTunggal, setCbtPgTunggal] = useState<number>(15);
  const [cbtPgKompleks, setCbtPgKompleks] = useState<number>(5);
  const [cbtMenjodohkan, setCbtMenjodohkan] = useState<number>(2);
  const [cbtBenarSalah, setCbtBenarSalah] = useState<number>(3);
  const [cbtDurasi, setCbtDurasi] = useState<number>(45);
  const [cbtPinGuru, setCbtPinGuru] = useState<string>('2026');
  const [cbtGenerating, setCbtGenerating] = useState<boolean>(false);
  const [cbtError, setCbtError] = useState<string | null>(null);
  const [cbtSuccessMsg, setCbtSuccessMsg] = useState<string | null>(null);
  const [cbtOutputTab, setCbtOutputTab] = useState<'preview' | 'editor' | 'json'>('preview');
  const [cbtImportJsonDraft, setCbtImportJsonDraft] = useState<string>('');
  const [cbtActiveJsonDraft, setCbtActiveJsonDraft] = useState<string>('');
  const [cbtJsonError, setCbtJsonError] = useState<string | null>(null);
  const [cbtActiveJsonError, setCbtActiveJsonError] = useState<string | null>(null);
  const [cbtShowPrompt, setCbtShowPrompt] = useState<boolean>(false);
  const [cbtShowImportPanel, setCbtShowImportPanel] = useState<boolean>(false);
  const [cbtFullscreenPreview, setCbtFullscreenPreview] = useState<boolean>(false);

  useEffect(() => {
    if (activeCbtQuiz) {
      setCbtActiveJsonDraft(JSON.stringify({ bankSoal: activeCbtQuiz.bankSoal }, null, 2));
      setCbtActiveJsonError(null);
    } else {
      setCbtActiveJsonDraft('');
    }
  }, [activeCbtQuiz?.id]);

  const [publishing, setPublishing] = useState(false);
  const [fetchingScores, setFetchingScores] = useState(false);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [editingEssaySub, setEditingEssaySub] = useState<QuizSubmission | null>(null);
  const [essayScoresDraft, setEssayScoresDraft] = useState<Record<string, number>>({});

  const activeQuiz: QuizItem | undefined = useMemo(
    () => adminState.quizzes.find((q) => q.id === selectedQuizId),
    [adminState.quizzes, selectedQuizId]
  );

  const classRoster = useMemo(
    () => getStudentsByKelas(selectedKelasId).map((s) => ({ nisn: s.nisn, nama: s.nama })),
    [selectedKelasId, adminState.students]
  );

  const handleSelectBahanSource = (unitId: string) => {
    setSelectedUnitId(unitId);
    setCbtSuccessMsg(null);
    const found = bahanSources.find((b) => b.unitId === unitId);
    if (found) {
      setCustomMateriText(found.plainText);
      setJudulKuis(`Kuis: ${found.judul}`);
      setPertemuanJpLabel(formatPertemuanJpLabel(found));
      const unitObj = legacy?.units?.find((u) => u.id === unitId);
      const matchedTp = unitObj?.tpId ? dynamicTPs.find((t) => t.id === unitObj.tpId) : undefined;
      if (matchedTp) {
        setSelectedTpKey(matchedTp.key);
        setCbtElemen(matchedTp.elemen || found.judul);
      }
    }
  };

  const handleRefreshDatabase = () => {
    setDbTick((t) => t + 1);
    const latest = getLegacyState();
    const latestMapel = getActiveMapelList(latest);
    if (latestMapel.length > 0 && !latestMapel.includes(selectedMapel)) {
      setSelectedMapel(latestMapel[0]);
    }
    const latestSources = getBahanAjarSources(latest);
    const latestTps = getDynamicTPs(latest);
    const target = latestSources.find((b) => b.unitId === selectedUnitId) || latestSources[0];
    if (target) {
      setSelectedUnitId(target.unitId);
      setCustomMateriText(target.plainText);
      setJudulKuis(`Kuis: ${target.judul}`);
      setPertemuanJpLabel(formatPertemuanJpLabel(target));
      const unitObj = latest?.units?.find((u) => u.id === target.unitId);
      const matchedTp = unitObj?.tpId ? latestTps.find((t) => t.id === unitObj.tpId) : undefined;
      if (matchedTp) {
        setSelectedTpKey(matchedTp.key);
        setCbtElemen(matchedTp.elemen || target.judul);
      }
      api?.toast(`Materi "${target.judul}" berhasil ditarik ulang dari database.`);
    } else {
      api?.toast('Belum ada data materi pada menu ATP & Bahan Ajar Mendalam.');
    }
  };

  const externalQuizPrompt = useMemo(() => {
    const kelasObj = adminState.classes.find((c) => c.id === selectedKelasId);
    const tpObj = dynamicTPs.find((t) => t.key === selectedTpKey);
    return buildQuizExternalPrompt({
      materiText: customMateriText,
      judul: judulKuis,
      mapel: selectedMapel,
      kelas: kelasObj ? `${kelasObj.nama} (Kelas ${kelasObj.tingkat})` : '',
      pertemuanJp: pertemuanJpLabel,
      tp: selectedSource?.tpLabel || tpObj?.fullText || '',
      jumlahPG,
      jumlahEsai,
      tingkatKesulitan: kesulitan,
    });
  }, [
    adminState.classes,
    customMateriText,
    dynamicTPs,
    jumlahEsai,
    jumlahPG,
    judulKuis,
    kesulitan,
    pertemuanJpLabel,
    selectedKelasId,
    selectedMapel,
    selectedSource,
    selectedTpKey,
  ]);

  const canvasEffectivePg = useMemo(() => {
    const subTotal = canvasPgTunggal + canvasPgKompleks + canvasMenjodohkan + canvasBenarSalah;
    return subTotal < 25 ? canvasPgTunggal + (25 - subTotal) : canvasPgTunggal;
  }, [canvasPgTunggal, canvasPgKompleks, canvasMenjodohkan, canvasBenarSalah]);

  const canvasTotalSoal =
    canvasEffectivePg + canvasPgKompleks + canvasMenjodohkan + canvasBenarSalah;

  const geminiCanvasQuizPrompt = useMemo(() => {
    const kelasObj = adminState.classes.find((c) => c.id === selectedKelasId);
    const sameLevelClasses = kelasObj
      ? adminState.classes.filter((c) => c.tingkat === kelasObj.tingkat).map((c) => c.nama)
      : adminState.classes.map((c) => c.nama);
    const tpObj = dynamicTPs.find((t) => t.key === selectedTpKey);
    return buildQuizGeminiCanvasPrompt({
      materiText: customMateriText,
      judul: judulKuis,
      mapel: selectedMapel,
      kelas: kelasObj ? `${kelasObj.nama} (Kelas ${kelasObj.tingkat})` : '',
      kelasList: sameLevelClasses,
      pertemuanJp: pertemuanJpLabel,
      tp: selectedSource?.tpLabel || tpObj?.fullText || '',
      kbc: selectedSource?.kbcTema || '',
      namaSekolah: legacy?.identitas?.namaSekolah || 'MA Banu Hasyim',
      guru: legacy?.identitas?.guru || '',
      pinGuru: canvasPinGuru,
      jumlahPG: canvasEffectivePg,
      jumlahPGKompleks: canvasPgKompleks,
      jumlahMenjodohkan: canvasMenjodohkan,
      jumlahBenarSalah: canvasBenarSalah,
      jumlahEsai: 0,
      durasiMenit: durasi,
      tingkatKesulitan: kesulitan,
      studentNames: includeRosterInCanvas ? classRoster : undefined,
    });
  }, [
    adminState.classes,
    canvasBenarSalah,
    canvasEffectivePg,
    canvasMenjodohkan,
    canvasPgKompleks,
    canvasPinGuru,
    classRoster,
    customMateriText,
    durasi,
    dynamicTPs,
    includeRosterInCanvas,
    judulKuis,
    kesulitan,
    legacy?.identitas?.guru,
    legacy?.identitas?.namaSekolah,
    pertemuanJpLabel,
    selectedKelasId,
    selectedMapel,
    selectedSource,
    selectedTpKey,
  ]);

  const cbtMetadata = useMemo(() => {
    const kelasObj = adminState.classes.find((c) => c.id === selectedKelasId);
    const tingkat = kelasObj?.tingkat || '11';
    const tingkatLabel = tingkat === '10' ? 'X' : tingkat === '12' ? 'XII' : 'XI';
    const faseLabel = tingkat === '10' ? 'Fase E' : 'Fase F';
    const sameLevelClasses = kelasObj
      ? adminState.classes.filter((c) => c.tingkat === kelasObj.tingkat).map((c) => c.nama)
      : adminState.classes.map((c) => c.nama);
    const tpObj = dynamicTPs.find((t) => t.key === selectedTpKey);
    const smtLabel = selectedSource ? (selectedSource.smt === 2 ? 'Genap' : 'Ganjil') : legacy?.identitas?.semester || 'Ganjil';
    const alokasiJp = selectedSource
      ? `${selectedSource.jp} JP (${pertemuanJpLabel})`
      : pertemuanJpLabel || '2 JP';
    return {
      namaSekolah: legacy?.identitas?.namaSekolah || 'MAS BANU HASYIM',
      tahunPelajaran: legacy?.identitas?.tahun || '2026 - 2027',
      semester: smtLabel,
      mapel: selectedMapel,
      elemen: cbtElemen || tpObj?.elemen || selectedSource?.judul || 'Materi Pokok',
      tingkatLabel,
      faseLabel,
      alokasiJp,
      judulTopik: judulKuis.replace(/^Kuis:\s*/i, '').trim() || selectedSource?.judul || 'Asesmen Formatif',
      tujuanPembelajaran: selectedSource?.tpLabel || tpObj?.fullText || '-',
      daftarKelas: sameLevelClasses.length > 0 ? sameLevelClasses : [`${tingkatLabel} - A`, `${tingkatLabel} - B`],
    };
  }, [
    adminState.classes,
    cbtElemen,
    dynamicTPs,
    judulKuis,
    legacy?.identitas?.namaSekolah,
    legacy?.identitas?.semester,
    legacy?.identitas?.tahun,
    pertemuanJpLabel,
    selectedKelasId,
    selectedMapel,
    selectedSource,
    selectedTpKey,
  ]);

  const cbtBankSoalPrompt = useMemo(
    () =>
      buildCbtBankSoalJsonPrompt({
        materiText: customMateriText,
        judul: cbtMetadata.judulTopik,
        mapel: cbtMetadata.mapel,
        kelas: `${cbtMetadata.tingkatLabel} (${cbtMetadata.faseLabel})`,
        pertemuanJp: pertemuanJpLabel,
        tp: cbtMetadata.tujuanPembelajaran,
        jumlahPgTunggal: cbtPgTunggal,
        jumlahPgKompleks: cbtPgKompleks,
        jumlahMenjodohkan: cbtMenjodohkan,
        jumlahBenarSalah: cbtBenarSalah,
        tingkatKesulitan: kesulitan,
      }),
    [
      cbtBenarSalah,
      cbtMenjodohkan,
      cbtMetadata,
      cbtPgKompleks,
      cbtPgTunggal,
      customMateriText,
      kesulitan,
      pertemuanJpLabel,
    ]
  );

  const generatedCbtHtml = useMemo(() => {
    if (!activeCbtQuiz || activeCbtQuiz.bankSoal.length === 0) return '';
    return buildCbtStandaloneHtml({
      namaSekolah: legacy?.identitas?.namaSekolah || 'MAS BANU HASYIM',
      tahunPelajaran: legacy?.identitas?.tahun || '2026 - 2027',
      semester: cbtMetadata.semester,
      mapel: activeCbtQuiz.mapel || cbtMetadata.mapel,
      elemen: activeCbtQuiz.elemen || cbtMetadata.elemen,
      tingkatLabel: activeCbtQuiz.tingkatLabel || cbtMetadata.tingkatLabel,
      faseLabel: activeCbtQuiz.faseLabel || cbtMetadata.faseLabel,
      alokasiJp: activeCbtQuiz.alokasiJp || cbtMetadata.alokasiJp,
      judulTopik: activeCbtQuiz.judulTopik || cbtMetadata.judulTopik,
      tujuanPembelajaran: activeCbtQuiz.tujuanPembelajaran || cbtMetadata.tujuanPembelajaran,
      pinGuru: activeCbtQuiz.pinGuru || cbtPinGuru,
      durasiMenit: activeCbtQuiz.durasiMenit || cbtDurasi,
      daftarKelas:
        activeCbtQuiz.daftarKelas && activeCbtQuiz.daftarKelas.length > 0
          ? activeCbtQuiz.daftarKelas
          : cbtMetadata.daftarKelas,
      bankSoal: activeCbtQuiz.bankSoal,
    });
  }, [
    activeCbtQuiz,
    cbtDurasi,
    cbtMetadata,
    cbtPinGuru,
    legacy?.identitas?.namaSekolah,
    legacy?.identitas?.tahun,
  ]);

  const saveQuizWithQuestions = (
    questions: QuizQuestion[],
    overrideJudul?: string,
    overrideDuration?: number
  ) => {
    const kelasObj = adminState.classes.find((c) => c.id === selectedKelasId);
    const tpObj = dynamicTPs.find((t) => t.key === selectedTpKey);
    const newId = createUid('quiz');
    const newQuiz: QuizItem = {
      id: newId,
      code: '',
      judul: (overrideJudul || judulKuis).trim() || 'Kuis Interaktif',
      mapel: selectedMapel,
      kelasId: selectedKelasId,
      kelasLabel: kelasObj?.nama || '',
      unitId: selectedUnitId || undefined,
      tpKey: selectedTpKey,
      tpLabel: tpObj?.shortLabel || selectedTpKey.toUpperCase(),
      durationMinutes: overrideDuration || durasi,
      isOpen: true,
      questions,
      submissions: [],
    };

    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      quizzes: [newQuiz, ...prev.quizzes],
    }));
    setAdminState(updated);
    setSelectedQuizId(newId);
  };

  const handleGenerateQuestions = async () => {
    setAiError(null);
    if (!customMateriText.trim()) {
      const msg = 'Pilih Bahan Ajar Mendalam atau isi teks materi terlebih dahulu.';
      setAiError(msg);
      api?.toast(msg);
      return;
    }
    setGenerating(true);
    try {
      const kelasObj = adminState.classes.find((c) => c.id === selectedKelasId);
      const tpObj = dynamicTPs.find((t) => t.key === selectedTpKey);

      const res = await fetch('/api/generate-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          materiText: customMateriText,
          judul: judulKuis,
          mapel: selectedMapel,
          kelas: kelasObj ? `${kelasObj.nama} (Kelas ${kelasObj.tingkat})` : '',
          tp: tpObj?.fullText || '',
          jumlahPG,
          jumlahEsai,
          tingkatKesulitan: kesulitan,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Gagal men-generate soal (HTTP ${res.status})`);
      }
      const questions: QuizQuestion[] = Array.isArray(data.questions) ? data.questions : [];
      if (questions.length === 0) {
        throw new Error('AI tidak menghasilkan soal. Coba ulangi dengan teks bahan ajar yang lebih jelas.');
      }

      saveQuizWithQuestions(questions);
      api?.toast(`Berhasil men-generate ${questions.length} soal kuis dari Bahan Ajar!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat soal dengan AI.';
      setAiError(msg);
      api?.toast(msg);
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyPrompt = async () => {
    if (!customMateriText.trim()) {
      api?.toast('Pilih Bahan Ajar Mendalam atau isi teks materi terlebih dahulu.');
      return;
    }
    const ok = await copyTextToClipboard(externalQuizPrompt);
    if (ok) {
      api?.toast('Prompt soal tersalin! Tempel ke Gemini atau ChatGPT, lalu tempel JSON hasilnya di sini.');
    } else {
      setShowPromptPreview(true);
      api?.toast('Salin prompt dari kotak pratinjau di bawah.');
    }
  };

  const handleDownloadPromptTxt = () => {
    const blob = new Blob([externalQuizPrompt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Prompt_Kuis_${(judulKuis || 'Soal').replace(/[^A-Za-z0-9_-]/g, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 300);
  };

  const handleCopyCanvasPrompt = async () => {
    if (!customMateriText.trim()) {
      api?.toast('Pilih Bahan Ajar Mendalam atau isi teks materi terlebih dahulu.');
      return;
    }
    const ok = await copyTextToClipboard(geminiCanvasQuizPrompt);
    if (ok) {
      api?.toast(
        'Prompt CBT Gemini Canvas tersalin! Buka Gemini → aktifkan Canvas → tempel & kirim, lalu Bagikan tautannya.'
      );
    } else {
      setShowCanvasPromptPreview(true);
      api?.toast('Salin prompt CBT dari kotak pratinjau di bawah.');
    }
  };

  const handleDownloadCanvasPromptTxt = () => {
    const blob = new Blob([geminiCanvasQuizPrompt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Prompt_CBT_Gemini_Canvas_${(judulKuis || 'Kuis').replace(/[^A-Za-z0-9_-]/g, '_')}.txt`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 300);
  };

  const handleImportQuizJson = (mode: 'new' | 'append') => {
    setJsonError(null);
    try {
      const parsed = parseImportedQuizJson(pastedJson);
      if (mode === 'append' && activeQuiz) {
        mutateActiveQuiz((q) => ({
          ...q,
          questions: [...q.questions, ...parsed.questions],
        }));
        setPastedJson('');
        api?.toast(`${parsed.questions.length} soal berhasil ditambahkan ke "${activeQuiz.judul}".`);
      } else {
        saveQuizWithQuestions(parsed.questions, parsed.judul, parsed.durationMinutes);
        setPastedJson('');
        api?.toast(
          `Kuis dengan ${parsed.questions.length} soal berhasil dimuat dari JSON! Klik "Publikasikan & Buat Link Siswa" untuk membagikan.`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Format JSON soal tidak valid.';
      setJsonError(msg);
      api?.toast(msg);
    }
  };

  const handleUploadQuizJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setPastedJson(text);
      setJsonError(null);
      const parsed = parseImportedQuizJson(text);
      saveQuizWithQuestions(parsed.questions, parsed.judul, parsed.durationMinutes);
      setPastedJson('');
      api?.toast(`File JSON berhasil diimpor (${parsed.questions.length} soal)!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca file JSON soal.';
      setJsonError(msg);
      api?.toast(msg);
    } finally {
      e.target.value = '';
    }
  };

  const handleGenerateCbtHtml = async () => {
    setCbtError(null);
    if (!customMateriText.trim()) {
      const msg = 'Pilih Bahan Ajar Mendalam atau isi teks materi JP terlebih dahulu.';
      setCbtError(msg);
      api?.toast(msg);
      return;
    }
    const totalReq = cbtPgTunggal + cbtPgKompleks + cbtMenjodohkan + cbtBenarSalah;
    if (totalReq <= 0) {
      const msg = 'Minimal harus ada 1 soal pada komposisi CBT.';
      setCbtError(msg);
      api?.toast(msg);
      return;
    }
    setCbtGenerating(true);
    try {
      const payload = {
        materiText: customMateriText,
        judul: cbtMetadata.judulTopik,
        mapel: cbtMetadata.mapel,
        kelas: `${cbtMetadata.tingkatLabel} (${cbtMetadata.faseLabel})`,
        pertemuanJp: pertemuanJpLabel,
        tp: cbtMetadata.tujuanPembelajaran,
        jumlahPgTunggal: cbtPgTunggal,
        jumlahPgKompleks: cbtPgKompleks,
        jumlahMenjodohkan: cbtMenjodohkan,
        jumlahBenarSalah: cbtBenarSalah,
        tingkatKesulitan: kesulitan,
      };

      let res = await fetch('/api/generate-cbt-quiz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let data = await res.json().catch(() => ({}));

      if (res.status === 404 && !data.error) {
        res = await fetch('/api/generate-quiz', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, mode: 'cbt-html' }),
        });
        data = await res.json().catch(() => ({}));
      }

      if (!res.ok) {
        if (res.status === 404 && !data.error) {
          setCbtShowImportPanel(true);
          throw new Error(
            'Endpoint server CBT belum tersedia (HTTP 404). Muat ulang halaman atau gunakan "Opsi Prompt / Tempel JSON" di bawah untuk menyusun soal lewat Gemini Web.'
          );
        }
        throw new Error(data.error || `Gagal men-generate CBT HTML (HTTP ${res.status})`);
      }
      const bankSoal: CbtBankSoalItem[] = Array.isArray(data.bankSoal) ? data.bankSoal : [];
      if (bankSoal.length === 0) {
        throw new Error('AI tidak menghasilkan soal CBT. Coba ulangi.');
      }
      const rec = saveNewCbtQuizRecord(bankSoal);
      setCbtJsonError(null);
      setCbtOutputTab('preview');
      setCbtSuccessMsg(
        `Kuis CBT "${rec.judulTopik}" (${bankSoal.length} soal) berhasil dibuat & tersimpan permanen.`
      );
      api?.toast(`Kuis CBT HTML (${bankSoal.length} soal) dibuat & tersimpan otomatis ke browser, server & Drive!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membuat kuis CBT HTML.';
      setCbtError(msg);
      api?.toast(msg);
    } finally {
      setCbtGenerating(false);
    }
  };

  const saveNewCbtQuizRecord = (bankSoal: CbtBankSoalItem[]) => {
    const now = new Date().toISOString();
    const newId = createUid('cbt');
    const record: CbtQuizRecord = {
      id: newId,
      judulTopik: cbtMetadata.judulTopik,
      mapel: cbtMetadata.mapel,
      elemen: cbtMetadata.elemen,
      tingkatLabel: cbtMetadata.tingkatLabel,
      faseLabel: cbtMetadata.faseLabel,
      alokasiJp: cbtMetadata.alokasiJp,
      tujuanPembelajaran: cbtMetadata.tujuanPembelajaran,
      kelasId: selectedKelasId,
      daftarKelas: cbtMetadata.daftarKelas,
      unitId: selectedUnitId || undefined,
      tpKey: selectedTpKey,
      durasiMenit: Math.max(5, Number(cbtDurasi) || 45),
      pinGuru: (cbtPinGuru || '2026').trim() || '2026',
      bankSoal,
      createdAt: now,
      updatedAt: now,
    };
    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      cbtQuizzes: [record, ...(prev.cbtQuizzes || [])],
    }));
    setAdminState(updated);
    setSelectedCbtId(newId);
    setCbtActiveJsonDraft(JSON.stringify({ bankSoal }, null, 2));
    setCbtActiveJsonError(null);
    return record;
  };

  const mutateActiveCbtQuiz = (updater: (rec: CbtQuizRecord) => CbtQuizRecord) => {
    if (!activeCbtQuiz) return;
    const targetId = activeCbtQuiz.id;
    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      cbtQuizzes: (prev.cbtQuizzes || []).map((c) =>
        c.id === targetId ? { ...updater(c), updatedAt: new Date().toISOString() } : c
      ),
    }));
    setAdminState(updated);
  };

  const handleDeleteCbtQuiz = (id: string) => {
    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      cbtQuizzes: (prev.cbtQuizzes || []).filter((c) => c.id !== id),
    }));
    setAdminState(updated);
    if (selectedCbtId === id) {
      const remaining = visibleCbtQuizzes.filter((c) => c.id !== id);
      setSelectedCbtId(remaining[0]?.id || '');
    }
    setCbtSuccessMsg(null);
    api?.toast('Kuis CBT tersimpan dihapus.');
  };

  const handleDownloadCbtHtmlForRecord = (rec: CbtQuizRecord) => {
    if (!rec || !rec.bankSoal || rec.bankSoal.length === 0) return;
    const html = buildCbtStandaloneHtml({
      namaSekolah: legacy?.identitas?.namaSekolah || 'MAS BANU HASYIM',
      tahunPelajaran: legacy?.identitas?.tahun || '2026 - 2027',
      semester: cbtMetadata.semester,
      mapel: rec.mapel || cbtMetadata.mapel,
      elemen: rec.elemen || cbtMetadata.elemen,
      tingkatLabel: rec.tingkatLabel || cbtMetadata.tingkatLabel,
      faseLabel: rec.faseLabel || cbtMetadata.faseLabel,
      alokasiJp: rec.alokasiJp || cbtMetadata.alokasiJp,
      judulTopik: rec.judulTopik || cbtMetadata.judulTopik,
      tujuanPembelajaran: rec.tujuanPembelajaran || cbtMetadata.tujuanPembelajaran,
      pinGuru: rec.pinGuru || cbtPinGuru,
      durasiMenit: rec.durasiMenit || cbtDurasi,
      daftarKelas:
        rec.daftarKelas && rec.daftarKelas.length > 0 ? rec.daftarKelas : cbtMetadata.daftarKelas,
      bankSoal: rec.bankSoal,
    });
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const cleanMapel = (rec.mapel || 'Mapel').replace(/[^A-Za-z0-9_-]/g, '_');
    const cleanTopik = (rec.judulTopik || 'Topik').slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '_');
    a.href = url;
    a.download = `CBT_${cleanMapel}_${rec.tingkatLabel || 'XI'}_${cleanTopik}.html`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 300);
    api?.toast('File CBT HTML lengkap (.html) berhasil diunduh! Siap dibagikan ke siswa.');
  };

  const handleDownloadCbtHtml = () => {
    if (activeCbtQuiz) {
      handleDownloadCbtHtmlForRecord(activeCbtQuiz);
    }
  };

  const handleCopyCbtHtml = async () => {
    if (!generatedCbtHtml) return;
    const ok = await copyTextToClipboard(generatedCbtHtml);
    api?.toast(
      ok
        ? 'Kode lengkap CBT HTML tersalin! Bisa ditempel ke editor/hosting atau file .html.'
        : 'Gagal menyalin otomatis. Gunakan tombol Unduh File CBT (.html).'
    );
  };

  const handleCopyCbtPrompt = async () => {
    if (!customMateriText.trim()) {
      api?.toast('Pilih Bahan Ajar Mendalam atau isi teks materi terlebih dahulu.');
      return;
    }
    const ok = await copyTextToClipboard(cbtBankSoalPrompt);
    if (ok) {
      api?.toast('Prompt JSON BANK_SOAL tersalin! Tempel hasil JSON-nya ke kotak tempel JSON CBT.');
    } else {
      setCbtShowPrompt(true);
      api?.toast('Salin prompt dari kotak pratinjau di bawah.');
    }
  };

  const handleApplyCbtJsonFromImport = (mode: 'new' | 'replace-active' = 'new') => {
    setCbtJsonError(null);
    try {
      const parsed = parseCbtBankSoalJson(cbtImportJsonDraft);
      if (mode === 'replace-active' && activeCbtQuiz) {
        mutateActiveCbtQuiz((rec) => ({ ...rec, bankSoal: parsed }));
        setCbtActiveJsonDraft(JSON.stringify({ bankSoal: parsed }, null, 2));
        setCbtSuccessMsg(
          `Kuis CBT "${activeCbtQuiz.judulTopik}" (${parsed.length} soal) berhasil diperbarui & tersimpan permanen.`
        );
        api?.toast(`Kuis CBT "${activeCbtQuiz.judulTopik}" diperbarui (${parsed.length} soal) & tersimpan otomatis!`);
      } else {
        const rec = saveNewCbtQuizRecord(parsed);
        setCbtSuccessMsg(
          `Kuis CBT "${rec.judulTopik}" (${parsed.length} soal) berhasil disimpan ke browser, server, cadangan laptop & Google Drive!`
        );
        api?.toast(`${parsed.length} soal CBT berhasil dimuat & tersimpan permanen!`);
      }
      setCbtImportJsonDraft('');
      setCbtShowImportPanel(false);
      setCbtOutputTab('preview');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Format JSON BANK_SOAL tidak valid.';
      setCbtJsonError(msg);
      api?.toast(msg);
    }
  };

  const handleApplyCbtActiveJson = () => {
    if (!activeCbtQuiz) return;
    setCbtActiveJsonError(null);
    try {
      const parsed = parseCbtBankSoalJson(cbtActiveJsonDraft);
      mutateActiveCbtQuiz((rec) => ({ ...rec, bankSoal: parsed }));
      setCbtActiveJsonDraft(JSON.stringify({ bankSoal: parsed }, null, 2));
      setCbtOutputTab('preview');
      setCbtSuccessMsg(
        `Perubahan ${parsed.length} soal pada "${activeCbtQuiz.judulTopik}" tersimpan permanen.`
      );
      api?.toast(`Perubahan ${parsed.length} soal CBT tersimpan otomatis ke browser, server & Google Drive!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Format JSON BANK_SOAL tidak valid.';
      setCbtActiveJsonError(msg);
      api?.toast(msg);
    }
  };

  const handleUploadCbtJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setCbtImportJsonDraft(text);
      const parsed = parseCbtBankSoalJson(text);
      const rec = saveNewCbtQuizRecord(parsed);
      setCbtImportJsonDraft('');
      setCbtJsonError(null);
      setCbtShowImportPanel(false);
      setCbtOutputTab('preview');
      setCbtSuccessMsg(
        `File JSON "${rec.judulTopik}" (${parsed.length} soal) berhasil disimpan permanen.`
      );
      api?.toast(`File JSON (${parsed.length} soal) berhasil dimuat & tersimpan permanen!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membaca file JSON BANK_SOAL.';
      setCbtJsonError(msg);
      api?.toast(msg);
    } finally {
      e.target.value = '';
    }
  };

  const handleUpdateCbtQuestion = (nomor: number, patch: Partial<CbtBankSoalItem>) => {
    if (!activeCbtQuiz) return;
    const next = activeCbtQuiz.bankSoal.map((item) =>
      item.nomor === nomor ? { ...item, ...patch } : item
    );
    mutateActiveCbtQuiz((rec) => ({ ...rec, bankSoal: next }));
    setCbtActiveJsonDraft(JSON.stringify({ bankSoal: next }, null, 2));
  };

  const handleCreateBlankQuiz = () => {
    setShowCbtGenerator(false);
    const kelasObj = adminState.classes.find((c) => c.id === selectedKelasId);
    const tpObj = dynamicTPs.find((t) => t.key === selectedTpKey);
    const newId = createUid('quiz');
    const newQuiz: QuizItem = {
      id: newId,
      code: '',
      judul: judulKuis.trim() || 'Kuis Manual Baru',
      mapel: selectedMapel,
      kelasId: selectedKelasId,
      kelasLabel: kelasObj?.nama || '',
      tpKey: selectedTpKey,
      tpLabel: tpObj?.shortLabel || selectedTpKey.toUpperCase(),
      durationMinutes: durasi,
      isOpen: true,
      questions: [
        {
          id: createUid('q'),
          type: 'pg',
          question: 'Tuliskan pertanyaan di sini...',
          options: ['Pilihan A', 'Pilihan B', 'Pilihan C', 'Pilihan D'],
          correctAnswerIndex: 0,
          explanation: '',
          essayRubric: '',
          points: 10,
        },
      ],
      submissions: [],
    };
    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      quizzes: [newQuiz, ...prev.quizzes],
    }));
    setAdminState(updated);
    setSelectedQuizId(newId);
    api?.toast('Draf kuis manual dibuat.');
  };

  const mutateActiveQuiz = (updater: (q: QuizItem) => QuizItem) => {
    if (!activeQuiz) return;
    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      quizzes: prev.quizzes.map((q) => (q.id === activeQuiz.id ? updater(q) : q)),
    }));
    setAdminState(updated);
  };

  const handleAddQuestion = (type: 'pg' | 'esai') => {
    mutateActiveQuiz((q) => ({
      ...q,
      questions: [
        ...q.questions,
        {
          id: createUid('q'),
          type,
          question: '',
          options: type === 'pg' ? ['Opsi A', 'Opsi B', 'Opsi C', 'Opsi D'] : [],
          correctAnswerIndex: 0,
          explanation: '',
          essayRubric: '',
          points: type === 'pg' ? 10 : 20,
        },
      ],
    }));
  };

  const handleUpdateQuestion = (qId: string, patch: Partial<QuizQuestion>) => {
    mutateActiveQuiz((quiz) => ({
      ...quiz,
      questions: quiz.questions.map((item) => (item.id === qId ? { ...item, ...patch } : item)),
    }));
  };

  const handleDeleteQuestion = (qId: string) => {
    mutateActiveQuiz((quiz) => ({
      ...quiz,
      questions: quiz.questions.filter((item) => item.id !== qId),
    }));
  };

  const handlePublishQuiz = async () => {
    if (!activeQuiz) return;
    if (activeQuiz.questions.length === 0) {
      api?.toast('Tambahkan minimal 1 soal sebelum mempublikasikan kuis.');
      return;
    }
    setPublishing(true);
    try {
      const roster = getStudentsByKelas(activeQuiz.kelasId).map((s) => ({
        id: s.id,
        nisn: s.nisn,
        nama: s.nama,
      }));

      const res = await fetch('/api/quizzes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeQuiz.id,
          code: activeQuiz.code || undefined,
          judul: activeQuiz.judul,
          mapel: activeQuiz.mapel,
          kelasId: activeQuiz.kelasId,
          kelasLabel: activeQuiz.kelasLabel,
          tpKey: activeQuiz.tpKey,
          tpLabel: activeQuiz.tpLabel,
          durationMinutes: activeQuiz.durationMinutes,
          isOpen: activeQuiz.isOpen,
          questions: activeQuiz.questions,
          roster,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Gagal mempublikasikan kuis (HTTP ${res.status})`);
      }

      mutateActiveQuiz((q) => ({
        ...q,
        code: data.code,
        isOpen: data.isOpen,
        publishedAt: data.updatedAt || new Date().toISOString(),
      }));
      api?.toast(`Kuis dipublikasikan! Kode akses siswa: ${data.code}`);
    } catch (err) {
      api?.toast(err instanceof Error ? err.message : 'Gagal mempublikasikan kuis.');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleOpen = async () => {
    if (!activeQuiz || !activeQuiz.code) return;
    const nextOpen = !activeQuiz.isOpen;
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(activeQuiz.code)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isOpen: nextOpen }),
      });
      if (!res.ok) throw new Error('Gagal mengubah status kuis.');
      mutateActiveQuiz((q) => ({ ...q, isOpen: nextOpen }));
      api?.toast(nextOpen ? 'Link kuis dibuka kembali untuk siswa.' : 'Link kuis ditutup.');
    } catch (err) {
      api?.toast(err instanceof Error ? err.message : 'Gagal mengubah status link kuis.');
    }
  };

  const handleFetchResults = async () => {
    if (!activeQuiz || !activeQuiz.code) return;
    setFetchingScores(true);
    try {
      const res = await fetch(`/api/quizzes/${encodeURIComponent(activeQuiz.code)}/results`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal mengambil rekap skor.');
      const submissions: QuizSubmission[] = Array.isArray(data.submissions) ? data.submissions : [];
      mutateActiveQuiz((q) => ({ ...q, submissions }));
      api?.toast(`Rekap diperbarui: ${submissions.length} siswa telah mengerjakan.`);
    } catch (err) {
      api?.toast(err instanceof Error ? err.message : 'Gagal mengambil skor dari server.');
    } finally {
      setFetchingScores(false);
    }
  };

  const handleSaveEssayScores = async () => {
    if (!activeQuiz || !activeQuiz.code || !editingEssaySub) return;
    try {
      const res = await fetch(
        `/api/quizzes/${encodeURIComponent(activeQuiz.code)}/submissions/${encodeURIComponent(editingEssaySub.id)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ essayScores: essayScoresDraft }),
        }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan nilai esai.');
      mutateActiveQuiz((q) => ({
        ...q,
        submissions: q.submissions.map((s) =>
          s.id === editingEssaySub.id ? data.submission : s
        ),
      }));
      setEditingEssaySub(null);
      api?.toast('Nilai esai tersimpan & skor total diperbarui.');
    } catch (err) {
      api?.toast(err instanceof Error ? err.message : 'Gagal menyimpan penilaian esai.');
    }
  };

  const handleSyncToGradeBook = () => {
    if (!activeQuiz || activeQuiz.submissions.length === 0) {
      api?.toast('Belum ada skor siswa untuk disinkronkan.');
      return;
    }

    const gradeKey = `${activeQuiz.kelasId}::${activeQuiz.mapel}`;
    let matchedCount = 0;

    const updated = updateAdminGuruState((prev) => {
      const classStudents = getStudentsByKelas(activeQuiz.kelasId, { activeOnly: false });
      const existingBook = prev.grades[gradeKey] || {
        weights: { ...DEFAULT_WEIGHTS },
        tpCount: Math.max(5, dynamicTPs.length),
        rows: {},
      };
      const nextRows = { ...existingBook.rows };

      activeQuiz.submissions.forEach((sub) => {
        const studentMatch =
          (sub.studentId && classStudents.find((s) => s.id === sub.studentId)) ||
          (sub.nisn && classStudents.find((s) => s.nisn.trim() === sub.nisn.trim())) ||
          classStudents.find(
            (s) => s.nama.trim().toLowerCase() === sub.studentName.trim().toLowerCase()
          );

        if (studentMatch) {
          matchedCount++;
          const prevRow = nextRows[studentMatch.id] || createEmptyGradeRow();
          nextRows[studentMatch.id] = {
            ...prevRow,
            formatif: {
              ...prevRow.formatif,
              [activeQuiz.tpKey]: sub.totalScore,
            },
          };
        }
      });

      return {
        ...prev,
        grades: {
          ...prev.grades,
          [gradeKey]: {
            ...existingBook,
            rows: nextRows,
          },
        },
        quizzes: prev.quizzes.map((q) =>
          q.id === activeQuiz.id ? { ...q, syncedToGradeAt: new Date().toISOString() } : q
        ),
      };
    });

    setAdminState(updated);
    if (matchedCount > 0) {
      api?.toast(
        `Berhasil menyinkronkan nilai ${matchedCount} siswa ke kolom Formatif ${activeQuiz.tpKey.toUpperCase()} di Daftar Nilai Harian!`
      );
    } else {
      api?.toast(
        'Belum ada nama/NISN pengiriman siswa yang cocok dengan daftar siswa di kelas ini.'
      );
    }
  };

  const handleDeleteQuiz = async (quiz: QuizItem) => {
    if (quiz.code) {
      fetch(`/api/quizzes/${encodeURIComponent(quiz.code)}`, { method: 'DELETE' }).catch(() => {});
    }
    const updated = updateAdminGuruState((prev) => ({
      ...prev,
      quizzes: prev.quizzes.filter((q) => q.id !== quiz.id),
    }));
    setAdminState(updated);
    if (selectedQuizId === quiz.id) {
      setSelectedQuizId(updated.quizzes[0]?.id || '');
    }
    api?.toast('Kuis dihapus.');
  };

  const studentLink = activeQuiz?.code
    ? `${window.location.origin}/?kuis=${activeQuiz.code}`
    : '';

  const handleCopyLink = async () => {
    if (!studentLink) return;
    const ok = await copyTextToClipboard(studentLink);
    if (ok) {
      api?.toast('Tautan kuis siswa disalin ke clipboard!');
    } else {
      api?.toast(`Salin manual tautan ini: ${studentLink}`);
    }
  };

  const handleCopyInviteMessage = async () => {
    if (!activeQuiz || !studentLink) return;
    const msg = `Assalamu'alaikum wr. wb.\nSilakan kerjakan Kuis Interaktif:\n\nJudul: ${activeQuiz.judul}\nMapel: ${activeQuiz.mapel}\nKelas: ${activeQuiz.kelasLabel || '-'}\nDurasi: ${activeQuiz.durationMinutes} menit\nKode Akses: ${activeQuiz.code}\n\nLink Pengerjaan:\n${studentLink}`;
    const ok = await copyTextToClipboard(msg);
    api?.toast(
      ok
        ? 'Pesan undangan & link kuis tersalin! Siap dibagikan ke grup siswa.'
        : 'Gagal menyalin otomatis. Gunakan tombol Salin Link.'
    );
  };

  const handleExportActiveQuizJson = () => {
    if (!activeQuiz) return;
    const payload = JSON.stringify(
      {
        judul: activeQuiz.judul,
        mapel: activeQuiz.mapel,
        durationMinutes: activeQuiz.durationMinutes,
        questions: activeQuiz.questions,
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Kuis_${activeQuiz.judul.replace(/[^A-Za-z0-9_-]/g, '_')}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(url);
      a.remove();
    }, 300);
    api?.toast('File JSON soal kuis diunduh.');
  };

  if (previewCode) {
    return <StudentQuizView code={previewCode} previewMode onClose={() => setPreviewCode(null)} />;
  }

  return (
    <div className="max-w-[1200px] mx-auto space-y-4">
      {/* Panel 1: Generator Soal AI / Salin Prompt + Tempel JSON / Generator Kuis CBT HTML */}
      <div className="panel noprint !max-w-none">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e9e4d4] pb-3 mb-4">
          <div>
            <h2 className="!border-0 !pb-0 !mb-1">
              {showCbtGenerator
                ? 'Generator Kuis CBT HTML (Dari Bahan Ajar Mendalam per JP)'
                : 'Kuis Interaktif (AI, Salin JSON & CBT Gemini Canvas)'}
            </h2>
            <p className="hint !mb-0">
              {showCbtGenerator ? (
                <>
                  Susun otomatis <b>1 file web CBT HTML lengkap</b> dari{' '}
                  <b>Bahan Ajar Mendalam tiap JP</b> dengan kerangka resmi madrasah (PG Tunggal, PG
                  Kompleks, Menjodohkan, Benar/Salah, Kunci &amp; Pembahasan, Refleksi, serta Dasbor
                  Guru ber-PIN).
                </>
              ) : (
                <>
                  Tarik materi langsung dari <b>Bahan Ajar Mendalam / Pertemuan JP</b>, lalu pilih{' '}
                  <b>Cara 1 (Generate AI)</b>, <b>Cara 2 (Salin Prompt JSON)</b>,{' '}
                  <b>Cara 3 (Salin Prompt CBT Gemini Canvas)</b>, atau gunakan menu{' '}
                  <b>Generator Kuis</b> di kanan atas untuk langsung menghasilkan file CBT HTML.
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn sm" onClick={handleRefreshDatabase}>
              <RefreshCw className="w-3.5 h-3.5" />
              Tarik Ulang Database
            </button>
            <button type="button" className="btn sm" onClick={handleCreateBlankQuiz}>
              <Plus className="w-4 h-4" />
              Buat Kuis Manual
            </button>
            <button
              type="button"
              className={`btn sm ${showCbtGenerator ? 'primary' : ''}`}
              onClick={() => setShowCbtGenerator((v) => !v)}
            >
              <FileCode2 className="w-4 h-4" />
              {showCbtGenerator
                ? 'Kembali ke Kuis Reguler'
                : visibleCbtQuizzes.length > 0
                  ? `Generator Kuis (${visibleCbtQuizzes.length})`
                  : 'Generator Kuis'}
            </button>
          </div>
        </div>

        {showCbtGenerator ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="f !mb-0">Sumber Bahan Ajar Mendalam tiap JP</label>
                    {selectedSource && (
                      <span className={`badge ${selectedSource.hasDeepBahanAjar ? '' : 'hots'}`}>
                        {selectedSource.hasDeepBahanAjar ? '✓ Materi Mendalam' : 'Ringkasan'}
                      </span>
                    )}
                  </div>
                  <select
                    className="in"
                    value={selectedUnitId}
                    onChange={(e) => handleSelectBahanSource(e.target.value)}
                  >
                    {bahanSources.length === 0 && (
                      <option value="">(Belum ada pertemuan — tempel teks materi di bawah)</option>
                    )}
                    {bahanSources.map((b) => {
                      const cbtCnt = countCbtForUnit(b);
                      return (
                        <option key={b.unitId} value={b.unitId}>
                          Pertemuan {b.meetingNumber} (Smt {b.smt} · {b.jp} JP): {b.judul}{' '}
                          {b.hasDeepBahanAjar ? '✓ Materi Mendalam' : b.hasDeepContent ? '(Konten)' : '(Ringkas)'}
                          {cbtCnt > 0 ? ` · ★ ${cbtCnt} Kuis CBT` : ''}
                        </option>
                      );
                    })}
                  </select>
                </div>

                <div>
                  <label className="f">Isi Teks Bahan Ajar Mendalam (Sumber Utama Soal CBT)</label>
                  <textarea
                    rows={10}
                    className="in text-xs leading-relaxed"
                    placeholder="Pilih pertemuan JP di atas atau tempel teks bahan ajar mendalam di sini..."
                    value={customMateriText}
                    onChange={(e) => setCustomMateriText(e.target.value)}
                  />
                </div>

                <div className="text-[11.5px] text-[#0b3c32] bg-[#e7f5ef] border border-[#8ac5b2] rounded-lg p-3 leading-relaxed">
                  <b>Kerangka CBT HTML Madrasah:</b> Header hijau zamrud ({cbtMetadata.namaSekolah}),
                  Kisi-kisi &amp; TP otomatis, Login Siswa &amp; Kisi-kisi 4 tipe soal (HOTS &amp;
                  literasi numerasi), font Arab Amiri RTL berharakat, tombol <b>Kunci Jawaban</b> +
                  afirmasi pembahasan, Refleksi Pembelajaran wajib, serta <b>Dasbor Guru ber-PIN</b>{' '}
                  (ekspor CSV &amp; cetak laporan).
                </div>
              </div>

              <div className="lg:col-span-7 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="f">Judul / Topik Materi</label>
                    <input
                      className="in"
                      value={judulKuis}
                      onChange={(e) => setJudulKuis(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="f">Mata Pelajaran</label>
                    <select
                      className="in"
                      value={selectedMapel}
                      onChange={(e) => setSelectedMapel(e.target.value)}
                    >
                      {mapelList.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="f">Kelas / Fase Sasaran</label>
                    <select
                      className="in"
                      value={selectedKelasId}
                      onChange={(e) => setSelectedKelasId(e.target.value)}
                    >
                      {adminState.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          Kelas {c.tingkat} — {c.nama}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="f">Elemen / Bab Materi</label>
                    <input
                      className="in"
                      placeholder="Contoh: Akhlak / Fiqih Muamalah / Qira'ah"
                      value={cbtElemen}
                      onChange={(e) => setCbtElemen(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="f">Pertemuan &amp; Alokasi JP</label>
                    <input
                      className="in"
                      value={pertemuanJpLabel}
                      onChange={(e) => setPertemuanJpLabel(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="f">Tujuan Pembelajaran (TP)</label>
                    <select
                      className="in"
                      value={selectedTpKey}
                      onChange={(e) => {
                        const key = e.target.value;
                        setSelectedTpKey(key);
                        const tp = dynamicTPs.find((t) => t.key === key);
                        if (tp?.elemen) setCbtElemen(tp.elemen);
                      }}
                    >
                      {dynamicTPs.map((tp) => (
                        <option key={tp.key} value={tp.key}>
                          {tp.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5 bg-[#f8faf5] border border-[#d9e2d9] rounded-xl p-3">
                  <div>
                    <label className="f !text-[11px]">PG Tunggal</label>
                    <input
                      type="number"
                      min={0}
                      max={30}
                      className="in !py-1.5 text-xs"
                      value={cbtPgTunggal}
                      onChange={(e) => setCbtPgTunggal(Math.max(0, Number(e.target.value)))}
                    />
                  </div>
                  <div>
                    <label className="f !text-[11px]">PG Kompleks</label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      className="in !py-1.5 text-xs"
                      value={cbtPgKompleks}
                      onChange={(e) => setCbtPgKompleks(Math.max(0, Number(e.target.value)))}
                    />
                  </div>
                  <div>
                    <label className="f !text-[11px]">Menjodohkan</label>
                    <input
                      type="number"
                      min={0}
                      max={10}
                      className="in !py-1.5 text-xs"
                      value={cbtMenjodohkan}
                      onChange={(e) => setCbtMenjodohkan(Math.max(0, Number(e.target.value)))}
                    />
                  </div>
                  <div>
                    <label className="f !text-[11px]">Benar/Salah</label>
                    <input
                      type="number"
                      min={0}
                      max={15}
                      className="in !py-1.5 text-xs"
                      value={cbtBenarSalah}
                      onChange={(e) => setCbtBenarSalah(Math.max(0, Number(e.target.value)))}
                    />
                  </div>
                  <div>
                    <label className="f !text-[11px]">Durasi (Mnt)</label>
                    <input
                      type="number"
                      min={5}
                      max={180}
                      className="in !py-1.5 text-xs"
                      value={cbtDurasi}
                      onChange={(e) => setCbtDurasi(Math.max(5, Number(e.target.value)))}
                    />
                  </div>
                  <div>
                    <label className="f !text-[11px]">PIN Guru</label>
                    <input
                      type="text"
                      className="in !py-1.5 text-xs font-mono"
                      value={cbtPinGuru}
                      onChange={(e) => setCbtPinGuru(e.target.value)}
                    />
                  </div>
                </div>

                <div className="rounded-xl border border-[#bcd6d2] bg-[#eaf5f3] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-[#0b3c32]">
                      <b>Total Komposisi:</b>{' '}
                      {cbtPgTunggal + cbtPgKompleks + cbtMenjodohkan + cbtBenarSalah} Soal · Kelas{' '}
                      {cbtMetadata.tingkatLabel} ({cbtMetadata.faseLabel}) · Smt {cbtMetadata.semester}
                      <div className="text-[11px] text-[#315449] mt-0.5">
                        Dropdown Kelas CBT: {cbtMetadata.daftarKelas.join(', ')}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={cbtGenerating}
                        onClick={handleGenerateCbtHtml}
                        className="btn primary"
                      >
                        <Sparkles className="w-4 h-4" />
                        {cbtGenerating
                          ? 'Menyusun CBT HTML dengan AI...'
                          : 'Generate Kuis CBT HTML Sekarang'}
                      </button>
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => setCbtShowImportPanel((v) => !v)}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        {cbtShowImportPanel ? 'Tutup Opsi JSON Manual' : 'Opsi Prompt / Tempel JSON'}
                      </button>
                      {visibleCbtQuizzes.length === 0 && (
                        cloudUser ? (
                          <button
                            type="button"
                            disabled={cloudSyncing}
                            onClick={handleCbtCloudSyncNow}
                            className="btn sm"
                            title={`Cloud Aktif: ${cloudUser.email || cloudUser.displayName || 'Google'}`}
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
                            {cloudSyncing ? 'Menyinkronkan...' : 'Sinkronkan Cloud'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={cloudSyncing}
                            onClick={handleCbtCloudSignIn}
                            className="btn sm"
                          >
                            <Cloud className="w-3.5 h-3.5 text-[#047857]" />
                            {cloudSyncing ? 'Menghubungkan...' : 'Sinkron Cloud'}
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {cbtError && (
                    <div className="p-2.5 rounded-lg bg-[#fbeeed] border border-[#e3b9b6] text-xs text-[#8a1c16] flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{cbtError}</span>
                    </div>
                  )}

                  {cbtShowImportPanel && (
                    <div className="p-3 rounded-lg bg-white border border-[#bcd6d2] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#0b3c32]">
                          Alternatif Manual: Salin Prompt BANK_SOAL atau Tempel JSON Soal
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" className="btn sm" onClick={handleCopyCbtPrompt}>
                            <Copy className="w-3.5 h-3.5" /> Salin Prompt JSON
                          </button>
                          <button
                            type="button"
                            className="btn sm"
                            onClick={() => setCbtShowPrompt((v) => !v)}
                          >
                            <FileText className="w-3.5 h-3.5" />{' '}
                            {cbtShowPrompt ? 'Sembunyikan Prompt' : 'Lihat Prompt'}
                          </button>
                          <label className="btn sm cursor-pointer">
                            <Upload className="w-3.5 h-3.5" /> Unggah .json
                            <input
                              type="file"
                              accept=".json,application/json"
                              className="hidden"
                              onChange={handleUploadCbtJsonFile}
                            />
                          </label>
                        </div>
                      </div>
                      {cbtShowPrompt && (
                        <textarea
                          readOnly
                          rows={6}
                          className="in text-[11px] font-mono bg-[#f8faf5]"
                          value={cbtBankSoalPrompt}
                        />
                      )}
                      <textarea
                        rows={5}
                        className="in text-xs font-mono"
                        placeholder='Tempel JSON { "bankSoal": [...] } di sini lalu klik Simpan & Muat ke Template CBT HTML...'
                        value={cbtImportJsonDraft}
                        onChange={(e) => {
                          setCbtImportJsonDraft(e.target.value);
                          if (cbtJsonError) setCbtJsonError(null);
                        }}
                      />
                      {cbtJsonError && (
                        <div className="text-xs text-[#8a1c16]">{cbtJsonError}</div>
                      )}
                      <div className="flex flex-wrap justify-end gap-2">
                        {activeCbtQuiz && (
                          <button
                            type="button"
                            className="btn sm"
                            onClick={() => handleApplyCbtJsonFromImport('replace-active')}
                          >
                            <Check className="w-3.5 h-3.5" /> Perbarui Kuis CBT Terpilih
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn primary sm"
                          onClick={() => handleApplyCbtJsonFromImport('new')}
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" /> Simpan &amp; Muat Kuis CBT Baru
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 space-y-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="f !mb-0">Sumber dari Bahan Ajar Mendalam / Pertemuan</label>
                {selectedSource && (
                  <span className={`badge ${selectedSource.hasDeepBahanAjar ? '' : 'hots'}`}>
                    {selectedSource.hasDeepBahanAjar ? '✓ Materi Mendalam' : 'Ringkasan'}
                  </span>
                )}
              </div>
              <select
                className="in"
                value={selectedUnitId}
                onChange={(e) => handleSelectBahanSource(e.target.value)}
              >
                {bahanSources.length === 0 && (
                  <option value="">(Belum ada pertemuan — tempel teks materi di bawah)</option>
                )}
                {bahanSources.map((b) => {
                  const cbtCnt = countCbtForUnit(b);
                  return (
                    <option key={b.unitId} value={b.unitId}>
                      Pertemuan {b.meetingNumber} (Smt {b.smt} · {b.jp} JP): {b.judul}{' '}
                      {b.hasDeepBahanAjar ? '✓ Materi Mendalam' : b.hasDeepContent ? '(Konten)' : '(Ringkas)'}
                      {cbtCnt > 0 ? ` · ★ ${cbtCnt} Kuis CBT` : ''}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="f">Isi Teks Bahan Ajar (Bisa Diedit Sebelum Diproses)</label>
              <textarea
                rows={9}
                className="in text-xs leading-relaxed"
                placeholder="Pilih pertemuan di atas atau tempel ringkasan bahan ajar di sini..."
                value={customMateriText}
                onChange={(e) => setCustomMateriText(e.target.value)}
              />
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="f">Judul Kuis</label>
                <input
                  className="in"
                  value={judulKuis}
                  onChange={(e) => setJudulKuis(e.target.value)}
                />
              </div>
              <div>
                <label className="f">Kelas Sasaran</label>
                <select
                  className="in"
                  value={selectedKelasId}
                  onChange={(e) => setSelectedKelasId(e.target.value)}
                >
                  {adminState.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Kelas {c.tingkat} — {c.nama}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="f">Mata Pelajaran</label>
                <select
                  className="in"
                  value={selectedMapel}
                  onChange={(e) => setSelectedMapel(e.target.value)}
                >
                  {mapelList.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="f">Pertemuan &amp; Alokasi JP yang Diajarkan</label>
                <input
                  className="in"
                  placeholder="Contoh: Pertemuan 2 (Semester 1 · 2 JP)"
                  value={pertemuanJpLabel}
                  onChange={(e) => setPertemuanJpLabel(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="f">Sinkron ke Kolom Nilai Formatif</label>
                <select
                  className="in"
                  value={selectedTpKey}
                  onChange={(e) => setSelectedTpKey(e.target.value)}
                >
                  {dynamicTPs.map((tp) => (
                    <option key={tp.key} value={tp.key}>
                      {tp.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="f">Soal PG</label>
                <input
                  type="number"
                  min={0}
                  max={25}
                  className="in"
                  value={jumlahPG}
                  onChange={(e) => setJumlahPG(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="f">Soal Esai</label>
                <input
                  type="number"
                  min={0}
                  max={10}
                  className="in"
                  value={jumlahEsai}
                  onChange={(e) => setJumlahEsai(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="f">Durasi (Menit)</label>
                <input
                  type="number"
                  min={5}
                  max={180}
                  className="in"
                  value={durasi}
                  onChange={(e) => setDurasi(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="f">Tingkat Kesulitan</label>
                <select
                  className="in"
                  value={kesulitan}
                  onChange={(e) => setKesulitan(e.target.value)}
                >
                  <option value="Dasar (LOTS)">Dasar (LOTS)</option>
                  <option value="Campuran (LOTS & HOTS)">Campuran (LOTS &amp; HOTS)</option>
                  <option value="Penalaran Tinggi (HOTS)">Penalaran (HOTS)</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl border border-[#d9e2d9] bg-[#f8faf5] p-3.5 space-y-3">
              <div className="flex flex-wrap gap-2 border-b border-[#e2e7dc] pb-2.5">
                <button
                  type="button"
                  onClick={() => setCreatorMode('ai')}
                  className={`btn sm ${creatorMode === 'ai' ? 'primary' : ''}`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Cara 1: Generate AI Langsung
                </button>
                <button
                  type="button"
                  onClick={() => setCreatorMode('prompt-json')}
                  className={`btn sm ${creatorMode === 'prompt-json' ? 'primary' : ''}`}
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Cara 2: Salin Prompt (Gemini / ChatGPT) &amp; Tempel JSON
                </button>
                <button
                  type="button"
                  onClick={() => setCreatorMode('gemini-canvas')}
                  className={`btn sm ${creatorMode === 'gemini-canvas' ? 'primary' : ''}`}
                >
                  <MonitorCheck className="w-3.5 h-3.5" />
                  Cara 3: Salin Prompt CBT (Gemini Canvas)
                </button>
              </div>

              {creatorMode === 'ai' ? (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-[#64736c]">
                      Soal otomatis disusun terstruktur (JSON) lengkap dengan opsi A–E, kunci, dan pembahasan.
                    </span>
                    <button
                      type="button"
                      disabled={generating}
                      onClick={handleGenerateQuestions}
                      className="btn primary"
                    >
                      <Sparkles className="w-4 h-4" />
                      {generating ? 'Menyusun Soal dengan Gemini AI...' : 'Generate Soal Otomatis (AI)'}
                    </button>
                  </div>

                  {aiError && (
                    <div className="p-3 rounded-lg bg-[#fbeeed] border border-[#e3b9b6] text-xs text-[#8a1c16] space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{aiError}</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setCreatorMode('prompt-json')}
                        >
                          <ClipboardPaste className="w-3.5 h-3.5" />
                          Beralih ke Cara 2 (Prompt JSON)
                        </button>
                        <button
                          type="button"
                          className="btn sm"
                          onClick={() => setCreatorMode('gemini-canvas')}
                        >
                          <MonitorCheck className="w-3.5 h-3.5" />
                          Beralih ke Cara 3 (CBT Gemini Canvas)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : creatorMode === 'prompt-json' ? (
                <div className="space-y-3">
                  <div className="text-xs text-[#315449] bg-[#eaf5f3] border border-[#bcd6d2] rounded-lg p-2.5">
                    <b>Langkah mudah pakai Gemini Web atau ChatGPT:</b> (1) Klik{' '}
                    <b>Salin Prompt Soal</b>, (2) Tempel &amp; kirim di Gemini/ChatGPT, (3) Salin JSON soal hasilnya ke kotak bawah lalu klik{' '}
                    <b>Buat Kuis dari JSON</b>. Setelah jadi, kuis langsung bisa dijalankan &amp; dibagikan ke siswa!
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn primary sm" onClick={handleCopyPrompt}>
                      <Copy className="w-3.5 h-3.5" /> Salin Prompt Soal (Gemini / ChatGPT)
                    </button>
                    <button type="button" className="btn sm" onClick={handleDownloadPromptTxt}>
                      <Download className="w-3.5 h-3.5" /> Unduh Prompt (.txt)
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setShowPromptPreview((v) => !v)}
                    >
                      <FileText className="w-3.5 h-3.5" />{' '}
                      {showPromptPreview ? 'Tutup Pratinjau Prompt' : 'Lihat Prompt'}
                    </button>
                  </div>

                  {showPromptPreview && (
                    <textarea
                      readOnly
                      rows={6}
                      className="in text-[11px] font-mono bg-white"
                      value={externalQuizPrompt}
                    />
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="f !mb-0">Tempel Hasil JSON Soal dari Gemini / ChatGPT</label>
                      <button
                        type="button"
                        className="text-[11px] font-semibold text-[#126451] underline cursor-pointer"
                        onClick={() => {
                          setPastedJson(SAMPLE_QUIZ_JSON);
                          setJsonError(null);
                        }}
                      >
                        Isi Contoh JSON
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      className="in text-xs font-mono"
                      placeholder='Tempel seluruh respons JSON soal dari Gemini atau ChatGPT di sini (boleh termasuk tanda ```json ... ```)...'
                      value={pastedJson}
                      onChange={(e) => {
                        setPastedJson(e.target.value);
                        if (jsonError) setJsonError(null);
                      }}
                    />
                  </div>

                  {jsonError && (
                    <div className="p-2.5 rounded-lg bg-[#fbeeed] border border-[#e3b9b6] text-xs text-[#8a1c16]">
                      {jsonError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn primary sm"
                      onClick={() => handleImportQuizJson('new')}
                    >
                      <ClipboardPaste className="w-3.5 h-3.5" /> Buat Kuis Baru dari JSON
                    </button>
                    {activeQuiz && (
                      <button
                        type="button"
                        className="btn sm"
                        onClick={() => handleImportQuizJson('append')}
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambahkan ke Kuis Aktif
                      </button>
                    )}
                    <label className="btn sm cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Unggah File .json
                      <input
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={handleUploadQuizJsonFile}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="text-xs text-[#0b3c32] bg-[#e7f5ef] border border-[#8ac5b2] rounded-lg p-3 space-y-1.5">
                    <div className="font-bold flex items-center gap-1.5">
                      <MonitorCheck className="w-4 h-4 text-[#0c6a5a]" />
                      Buat Aplikasi Web CBT Siap Bagikan di Gemini Canvas (Min. 25 Soal)
                    </div>
                    <p className="leading-relaxed text-[#1f5547]">
                      Prompt otomatis memerintahkan Gemini Canvas membangun{' '}
                      <b>Aplikasi Web CBT interaktif siap pakai</b> (bukan sekadar kode HTML
                      mentah) bernuansa Islami hijau zamrud &amp; emas dengan{' '}
                      <b>Dasbor Guru ber-PIN</b>, tombol <b>Kunci Jawaban + Afirmasi &amp; Pembahasan</b>{' '}
                      per soal, dukungan <b>font Arab berharakat (RTL)</b>, dan{' '}
                      <b>Refleksi Pembelajaran</b>. Jumlah soal wajib minimal <b>25 soal</b>; jika
                      teks bahan ajar kurang luas, Gemini otomatis melengkapi dari referensi internet
                      yang relevan dengan materi.
                    </p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <span className="badge">Mapel: {selectedMapel}</span>
                      <span className="badge">{pertemuanJpLabel}</span>
                      <span className="badge">
                        {adminState.classes.find((c) => c.id === selectedKelasId)?.nama || 'Kelas'}
                      </span>
                      <span className="badge hots">
                        Total {canvasTotalSoal} Soal (Min. 25) · {durasi} Menit
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 bg-white border border-[#d3dcdf] rounded-lg p-2.5">
                    <div>
                      <label className="f !text-[11px]">PG Tunggal (A–E)</label>
                      <input
                        type="number"
                        min={0}
                        max={40}
                        className="in !py-1 text-xs"
                        value={canvasPgTunggal}
                        onChange={(e) => setCanvasPgTunggal(Math.max(0, Number(e.target.value)))}
                      />
                    </div>
                    <div>
                      <label className="f !text-[11px]">PG Kompleks (A–E)</label>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        className="in !py-1 text-xs"
                        value={canvasPgKompleks}
                        onChange={(e) => setCanvasPgKompleks(Math.max(0, Number(e.target.value)))}
                      />
                    </div>
                    <div>
                      <label className="f !text-[11px]">Menjodohkan</label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        className="in !py-1 text-xs"
                        value={canvasMenjodohkan}
                        onChange={(e) => setCanvasMenjodohkan(Math.max(0, Number(e.target.value)))}
                      />
                    </div>
                    <div>
                      <label className="f !text-[11px]">Benar / Salah</label>
                      <input
                        type="number"
                        min={0}
                        max={15}
                        className="in !py-1 text-xs"
                        value={canvasBenarSalah}
                        onChange={(e) => setCanvasBenarSalah(Math.max(0, Number(e.target.value)))}
                      />
                    </div>
                    <div>
                      <label className="f !text-[11px]">PIN Dasbor Guru</label>
                      <input
                        type="text"
                        className="in !py-1 text-xs font-mono"
                        placeholder="2026"
                        value={canvasPinGuru}
                        onChange={(e) => setCanvasPinGuru(e.target.value)}
                      />
                    </div>
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs text-[#14222b] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      className="w-3.5 h-3.5 accent-[#0c6a5a] rounded cursor-pointer"
                      checked={includeRosterInCanvas}
                      onChange={(e) => setIncludeRosterInCanvas(e.target.checked)}
                    />
                    <span>
                      Sertakan daftar nama siswa kelas ini ({classRoster.length} siswa) untuk dropdown
                      login di CBT Canvas
                    </span>
                  </label>

                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn primary sm" onClick={handleCopyCanvasPrompt}>
                      <Copy className="w-3.5 h-3.5" /> Salin Prompt CBT (Gemini Canvas)
                    </button>
                    <a
                      href="https://gemini.google.com/app"
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={handleCopyCanvasPrompt}
                      className="btn sm !no-underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#0c6a5a]" /> Salin Prompt &amp; Buka
                      Gemini
                    </a>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={handleDownloadCanvasPromptTxt}
                    >
                      <Download className="w-3.5 h-3.5" /> Unduh Prompt (.txt)
                    </button>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setShowCanvasPromptPreview((v) => !v)}
                    >
                      <FileText className="w-3.5 h-3.5" />{' '}
                      {showCanvasPromptPreview ? 'Tutup Pratinjau Prompt' : 'Lihat Prompt'}
                    </button>
                  </div>

                  {showCanvasPromptPreview && (
                    <textarea
                      readOnly
                      rows={8}
                      className="in text-[11px] font-mono bg-white"
                      value={geminiCanvasQuizPrompt}
                    />
                  )}

                  <div className="text-[11.5px] text-[#315449] bg-white border border-[#d3dcdf] rounded-lg p-2.5 leading-relaxed">
                    <b>Cara pakai cepat:</b> (1) Pastikan <b>Mapel</b>, <b>Pertemuan &amp; JP</b>,
                    dan <b>Teks Bahan Ajar</b> sudah sesuai. (2) Klik{' '}
                    <b>Salin Prompt &amp; Buka Gemini</b>, aktifkan tombol <b>Canvas</b> di kotak
                    pesan Gemini lalu tempel (<code>Ctrl+V</code>) dan kirim. (3) Setelah CBT
                    tampil di Gemini Canvas, klik <b>Bagikan (Share)</b> di pojok kanan atas untuk
                    membagikan link CBT ke siswa.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Daftar Kuis CBT HTML Tersimpan (Hanya tampil jika Mapel & JP yang dibuka sudah memiliki Kuis CBT) */}
      {visibleCbtQuizzes.length > 0 && (
        <div className="panel noprint !max-w-none">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
            <div>
              <h2 className="!border-0 !pb-0 !mb-0.5">
                Daftar Kuis CBT HTML Tersimpan ({visibleCbtQuizzes.length})
              </h2>
              <p className="hint !mb-0 text-xs">
                Menampilkan kuis CBT untuk mapel <b>{selectedMapel}</b> ·{' '}
                <b>{pertemuanJpLabel}</b>. Otomatis tersimpan di peramban, server aplikasi,{' '}
                <b>Cadangan (.json)</b>, <b>Google Drive</b> &amp; <b>Cloud CBT</b>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {cloudUser ? (
                <>
                  <span className="badge !bg-[#e7f5ef] !text-[#0b3c32] !border-[#8ac5b2] flex items-center gap-1">
                    <Cloud className="w-3.5 h-3.5 text-[#047857]" />
                    Cloud Aktif: {cloudUser.email || cloudUser.displayName || 'Akun Google'}
                    {cloudLastSyncAt ? ` · ${cloudLastSyncAt}` : ''}
                  </span>
                  <button
                    type="button"
                    disabled={cloudSyncing}
                    onClick={handleCbtCloudSyncNow}
                    className="btn sm"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${cloudSyncing ? 'animate-spin' : ''}`} />
                    {cloudSyncing ? 'Menyinkronkan...' : 'Sinkronkan Cloud'}
                  </button>
                  <button
                    type="button"
                    onClick={handleCbtCloudSignOut}
                    className="btn sm"
                    title="Keluar dari akun sinkronisasi Cloud CBT"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Keluar
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={cloudSyncing}
                  onClick={handleCbtCloudSignIn}
                  className="btn sm primary"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  {cloudSyncing ? 'Menghubungkan...' : 'Masuk Google (Sinkron Lintas Komputer)'}
                </button>
              )}
            </div>
          </div>
          {cloudSyncError && (
            <div className="mb-3 p-2.5 rounded-lg bg-[#fbeeed] border border-[#e3b9b6] text-xs text-[#8a1c16] flex items-center justify-between gap-2">
              <span>{cloudSyncError}</span>
              <button
                type="button"
                className="text-[#8a1c16] hover:opacity-70 cursor-pointer"
                onClick={() => setCloudSyncError(null)}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {cbtSuccessMsg && (
            <div className="mb-3 p-2.5 rounded-lg bg-[#e7f5ef] border border-[#8ac5b2] text-xs text-[#0b3c32] flex items-center justify-between gap-2">
              <span className="font-semibold">✓ {cbtSuccessMsg}</span>
              <button
                type="button"
                className="text-[#0b3c32] hover:opacity-70 cursor-pointer"
                onClick={() => setCbtSuccessMsg(null)}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {visibleCbtQuizzes.map((c) => {
              const isSelected = showCbtGenerator && c.id === activeCbtQuiz?.id;
              return (
                <div
                  key={c.id}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 transition ${
                    isSelected
                      ? 'bg-[#e2f0e8] border-[#126451] text-[#0b3c32]'
                      : 'bg-[#fffdf8] border-[#d9e2d9] hover:bg-[#f4f7ef]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCbtId(c.id);
                      setShowCbtGenerator(true);
                      setCbtOutputTab('preview');
                    }}
                    className="text-left cursor-pointer"
                  >
                    <div className="font-bold text-xs flex items-center gap-1.5">
                      <span>{c.judulTopik}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#047857] text-white text-[10px]">
                        CBT HTML
                      </span>
                    </div>
                    <div className="text-[11px] text-[#64736c]">
                      {c.mapel} · {c.tingkatLabel} · {c.bankSoal.length} soal · PIN {c.pinGuru}
                    </div>
                  </button>
                  <button
                    type="button"
                    title="Unduh file CBT HTML (.html)"
                    onClick={() => handleDownloadCbtHtmlForRecord(c)}
                    className="p-1 rounded text-[#0c6a5a] hover:bg-[#e7f5ef] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Hapus kuis CBT ini"
                    onClick={() => handleDeleteCbtQuiz(c.id)}
                    className="p-1 rounded text-[#8a1c16] hover:bg-[#fbeeed] cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Hasil Generator CBT HTML Standalone */}
      {showCbtGenerator && activeCbtQuiz && cbtBankSoal.length > 0 && (
        <div className="panel noprint !max-w-none space-y-4 border-l-4 border-l-[#047857]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#e9e4d4] pb-3">
            <div>
              <h2 className="!border-0 !pb-0 !mb-1">
                {activeCbtQuiz.judulTopik} ({cbtBankSoal.length} Soal · {activeCbtQuiz.mapel})
              </h2>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="badge">
                  {activeCbtQuiz.tingkatLabel} ({activeCbtQuiz.faseLabel})
                </span>
                <span className="badge">{activeCbtQuiz.alokasiJp}</span>
                <span className="badge hots">PIN Guru: {activeCbtQuiz.pinGuru || '2026'}</span>
                <span className="badge">Durasi: {activeCbtQuiz.durasiMenit} Menit</span>
                <span className="badge">✓ Tersimpan (Browser, Laptop &amp; Drive)</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn primary" onClick={handleDownloadCbtHtml}>
                <Download className="w-4 h-4" /> Unduh File CBT (.html)
              </button>
              <button type="button" className="btn sm" onClick={handleCopyCbtHtml}>
                <Copy className="w-3.5 h-3.5" /> Salin Kode HTML Lengkap
              </button>
              <button
                type="button"
                className="btn sm"
                onClick={() => setCbtFullscreenPreview(true)}
              >
                <Maximize2 className="w-3.5 h-3.5" /> Pratinjau Layar Penuh
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 border-b border-[#e9e4d4] pb-2.5">
            <button
              type="button"
              className={`btn sm ${cbtOutputTab === 'preview' ? 'primary' : ''}`}
              onClick={() => setCbtOutputTab('preview')}
            >
              <Eye className="w-3.5 h-3.5" /> Pratinjau Interaktif CBT
            </button>
            <button
              type="button"
              className={`btn sm ${cbtOutputTab === 'editor' ? 'primary' : ''}`}
              onClick={() => setCbtOutputTab('editor')}
            >
              <FileText className="w-3.5 h-3.5" /> Edit Butir Soal ({cbtBankSoal.length})
            </button>
            <button
              type="button"
              className={`btn sm ${cbtOutputTab === 'json' ? 'primary' : ''}`}
              onClick={() => setCbtOutputTab('json')}
            >
              <Code2 className="w-3.5 h-3.5" /> Kode JSON BANK_SOAL
            </button>
          </div>

          {cbtOutputTab === 'preview' && (
            <iframe
              title="Pratinjau Aplikasi CBT HTML"
              srcDoc={generatedCbtHtml}
              className="w-full h-[760px] rounded-xl border border-[#bcd6d2] bg-white shadow-sm"
            />
          )}

          {cbtOutputTab === 'editor' && (
            <div className="space-y-3 max-h-[760px] overflow-y-auto pr-1">
              {cbtBankSoal.map((q) => (
                <div
                  key={q.nomor}
                  className="p-4 rounded-xl border border-[#d9e2d9] bg-[#fffdf8] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-[#0b3c32]">Soal No. {q.nomor}</span>
                      <span className="badge">
                        {q.tipe === 'pg_tunggal'
                          ? 'PG Tunggal'
                          : q.tipe === 'pg_kompleks'
                            ? 'PG Kompleks'
                            : q.tipe === 'menjodohkan'
                              ? 'Menjodohkan'
                              : 'Benar / Salah'}
                      </span>
                    </div>
                  </div>

                  <div>
                    <label className="f !text-[11px]">Stimulus / Konteks (mendukung tag HTML &amp; Arab)</label>
                    <textarea
                      rows={2}
                      className="in text-xs"
                      value={q.stimulus}
                      onChange={(e) => handleUpdateCbtQuestion(q.nomor, { stimulus: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className="f !text-[11px]">Pertanyaan</label>
                    <textarea
                      rows={2}
                      className="in text-sm"
                      value={q.pertanyaan}
                      onChange={(e) => handleUpdateCbtQuestion(q.nomor, { pertanyaan: e.target.value })}
                    />
                  </div>

                  {(q.tipe === 'pg_tunggal' || q.tipe === 'pg_kompleks') && q.opsi && (
                    <div className="space-y-1.5">
                      {q.opsi.map((opt, oi) => {
                        const isChecked =
                          q.tipe === 'pg_tunggal'
                            ? q.kunci === opt.id
                            : Array.isArray(q.kunci) && q.kunci.includes(opt.id);
                        return (
                          <div key={opt.id} className="flex items-center gap-2">
                            <input
                              type={q.tipe === 'pg_tunggal' ? 'radio' : 'checkbox'}
                              name={`cbt_ans_${q.nomor}`}
                              className="accent-[#047857]"
                              checked={isChecked}
                              onChange={() => {
                                if (q.tipe === 'pg_tunggal') {
                                  handleUpdateCbtQuestion(q.nomor, { kunci: opt.id });
                                } else {
                                  const curr = Array.isArray(q.kunci) ? q.kunci : [];
                                  const next = curr.includes(opt.id)
                                    ? curr.filter((k) => k !== opt.id)
                                    : [...curr, opt.id];
                                  handleUpdateCbtQuestion(q.nomor, {
                                    kunci: next.length ? next : [opt.id],
                                  });
                                }
                              }}
                              title="Tandai sebagai kunci jawaban"
                            />
                            <span className="text-xs font-bold w-5">{opt.id}.</span>
                            <input
                              className="in text-xs !py-1"
                              value={opt.teks}
                              onChange={(e) => {
                                const nextOpsi = [...(q.opsi || [])];
                                nextOpsi[oi] = { ...opt, teks: e.target.value };
                                handleUpdateCbtQuestion(q.nomor, { opsi: nextOpsi });
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {q.tipe === 'benar_salah' && (
                    <div className="flex items-center gap-4 text-xs">
                      <span className="font-semibold text-[#0b3c32]">Kunci Jawaban:</span>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name={`cbt_bs_${q.nomor}`}
                          checked={q.kunci === 'BENAR'}
                          onChange={() => handleUpdateCbtQuestion(q.nomor, { kunci: 'BENAR' })}
                        />
                        BENAR
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name={`cbt_bs_${q.nomor}`}
                          checked={q.kunci === 'SALAH'}
                          onChange={() => handleUpdateCbtQuestion(q.nomor, { kunci: 'SALAH' })}
                        />
                        SALAH
                      </label>
                    </div>
                  )}

                  {q.tipe === 'menjodohkan' && q.pasangan && q.pilihanKanan && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                      <div className="space-y-1.5">
                        <div className="font-bold text-[#0b3c32]">Pernyataan Kiri &amp; Kunci:</div>
                        {q.pasangan.map((p, pi) => (
                          <div key={p.id} className="flex items-center gap-1.5">
                            <input
                              className="in text-xs !py-1"
                              value={p.kiri}
                              onChange={(e) => {
                                const nextPas = [...(q.pasangan || [])];
                                nextPas[pi] = { ...p, kiri: e.target.value };
                                handleUpdateCbtQuestion(q.nomor, { pasangan: nextPas });
                              }}
                            />
                            <select
                              className="in !w-16 text-xs !py-1 font-bold"
                              value={p.kunciKanan}
                              onChange={(e) => {
                                const nextPas = [...(q.pasangan || [])];
                                nextPas[pi] = { ...p, kunciKanan: e.target.value };
                                handleUpdateCbtQuestion(q.nomor, { pasangan: nextPas });
                              }}
                            >
                              {q.pilihanKanan?.map((pk) => (
                                <option key={pk.id} value={pk.id}>
                                  {pk.id}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                      <div className="space-y-1.5">
                        <div className="font-bold text-[#0b3c32]">Pilihan Kanan:</div>
                        {q.pilihanKanan.map((pk, pki) => (
                          <div key={pk.id} className="flex items-center gap-1.5">
                            <span className="font-bold w-5">{pk.id}.</span>
                            <input
                              className="in text-xs !py-1"
                              value={pk.teks}
                              onChange={(e) => {
                                const nextKanan = [...(q.pilihanKanan || [])];
                                nextKanan[pki] = { ...pk, teks: e.target.value };
                                handleUpdateCbtQuestion(q.nomor, { pilihanKanan: nextKanan });
                              }}
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="f !text-[11px]">Pembahasan Afirmasi</label>
                    <input
                      className="in text-xs !py-1.5"
                      value={q.pembahasan}
                      onChange={(e) =>
                        handleUpdateCbtQuestion(q.nomor, { pembahasan: e.target.value })
                      }
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {cbtOutputTab === 'json' && (
            <div className="space-y-2.5">
              <textarea
                rows={16}
                className="in text-xs font-mono"
                value={cbtActiveJsonDraft}
                onChange={(e) => {
                  setCbtActiveJsonDraft(e.target.value);
                  if (cbtActiveJsonError) setCbtActiveJsonError(null);
                }}
              />
              {cbtActiveJsonError && (
                <div className="text-xs text-[#8a1c16]">{cbtActiveJsonError}</div>
              )}
              <div className="flex justify-end">
                <button type="button" className="btn primary sm" onClick={handleApplyCbtActiveJson}>
                  <Check className="w-3.5 h-3.5" /> Simpan &amp; Perbarui Pratinjau dari JSON
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {showCbtGenerator && cbtFullscreenPreview && generatedCbtHtml && activeCbtQuiz && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex flex-col p-3 sm:p-5">
          <div className="flex items-center justify-between bg-[#064e3b] text-white px-4 py-2.5 rounded-t-xl">
            <span className="font-bold text-sm">
              Pratinjau Layar Penuh CBT HTML — {activeCbtQuiz.judulTopik} ({activeCbtQuiz.mapel} ·{' '}
              {activeCbtQuiz.tingkatLabel})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn sm !bg-amber-400 !text-slate-900 !border-amber-300"
                onClick={handleDownloadCbtHtml}
              >
                <Download className="w-3.5 h-3.5" /> Unduh .html
              </button>
              <button
                type="button"
                className="btn sm"
                onClick={() => setCbtFullscreenPreview(false)}
              >
                <X className="w-4 h-4" /> Tutup
              </button>
            </div>
          </div>
          <iframe
            title="Pratinjau Layar Penuh CBT HTML"
            srcDoc={generatedCbtHtml}
            className="w-full flex-1 bg-white rounded-b-xl border-0"
          />
        </div>
      )}

      {/* Daftar Kuis Tersimpan */}
      {!showCbtGenerator && adminState.quizzes.length > 0 && (
        <div className="panel noprint !max-w-none">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="!border-0 !pb-0 !mb-0">Daftar Kuis ({adminState.quizzes.length})</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {adminState.quizzes.map((q) => {
              const active = q.id === activeQuiz?.id;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setSelectedQuizId(q.id)}
                  className={`px-3 py-2 rounded-lg border text-left transition cursor-pointer ${
                    active
                      ? 'bg-[#e2f0e8] border-[#126451] text-[#0b3c32]'
                      : 'bg-[#fffdf8] border-[#d9e2d9] hover:bg-[#f4f7ef]'
                  }`}
                >
                  <div className="font-bold text-xs flex items-center gap-1.5">
                    <span>{q.judul}</span>
                    {q.code && (
                      <span className="px-1.5 py-0.5 rounded bg-[#0b3c32] text-[#fff8e8] text-[10px]">
                        {q.code}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[#64736c]">
                    {q.kelasLabel || 'Semua'} · {q.questions.length} soal · {q.submissions.length} hasil
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Workspace Editor, Publikasi Link & Rekap Skor Kuis Terpilih */}
      {!showCbtGenerator && activeQuiz && (
        <div className="space-y-4">
          {/* Panel Publikasi & Link Siswa */}
          <div className="panel noprint !max-w-none border-l-4 border-l-[#c7a45b]">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <h2 className="!border-0 !pb-0 !mb-1">{activeQuiz.judul}</h2>
                <div className="text-xs text-[#64736c] flex flex-wrap gap-2">
                  <span className="badge">{activeQuiz.kelasLabel || 'Kelas'}</span>
                  <span className="badge">{activeQuiz.mapel}</span>
                  <span className="badge hots">Target Nilai: {activeQuiz.tpLabel}</span>
                  <span className="badge">{activeQuiz.questions.length} Soal</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={publishing}
                  onClick={handlePublishQuiz}
                  className="btn primary"
                >
                  <Globe className="w-4 h-4" />
                  {publishing
                    ? 'Mempublikasikan...'
                    : activeQuiz.code
                      ? 'Perbarui Kuis Terpublikasi'
                      : 'Publikasikan & Buat Link Siswa'}
                </button>
                <button
                  type="button"
                  className="btn sm"
                  onClick={handleExportActiveQuizJson}
                >
                  <Download className="w-4 h-4" /> Ekspor JSON
                </button>
                <button
                  type="button"
                  className="btn sm danger"
                  onClick={() => handleDeleteQuiz(activeQuiz)}
                >
                  <Trash2 className="w-4 h-4" /> Hapus Kuis
                </button>
              </div>
            </div>

            {activeQuiz.code ? (
              <div className="p-3.5 rounded-xl bg-[#eaf5f3] border border-[#bcd6d2] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs font-bold text-[#0b3c32]">
                    Kode Akses Siswa:{' '}
                    <span className="px-2 py-0.5 rounded bg-[#0b3c32] text-[#fff8e8] font-mono">
                      {activeQuiz.code}
                    </span>{' '}
                    <span className="ml-2 font-normal">
                      ({activeQuiz.isOpen ? 'Status: Dibuka' : 'Status: Ditutup'})
                    </span>
                  </div>
                  <div className="text-xs font-mono text-[#126451] break-all">{studentLink}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn sm" onClick={handleCopyLink}>
                    <Copy className="w-3.5 h-3.5" /> Salin Link
                  </button>
                  <button type="button" className="btn sm" onClick={handleCopyInviteMessage}>
                    <Share2 className="w-3.5 h-3.5" /> Salin Pesan WA Siswa
                  </button>
                  <button
                    type="button"
                    className="btn sm"
                    onClick={() => setPreviewCode(activeQuiz.code)}
                  >
                    <Eye className="w-3.5 h-3.5" /> Pratinjau Mode Siswa
                  </button>
                  <button type="button" className="btn sm" onClick={handleToggleOpen}>
                    {activeQuiz.isOpen ? (
                      <>
                        <Lock className="w-3.5 h-3.5" /> Tutup Akses
                      </>
                    ) : (
                      <>
                        <Unlock className="w-3.5 h-3.5" /> Buka Akses
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[#6b4a00] bg-[#fff6e0] border border-[#f0d58a] rounded-lg px-3 py-2">
                Kuis ini masih berupa draf lokal. Periksa butir soal di bawah lalu klik{' '}
                <b>Publikasikan &amp; Buat Link Siswa</b> untuk menghasilkan kode akses web siswa.
              </div>
            )}
          </div>

          {/* Panel Rekap Skor Otomatis & Sinkronisasi ke Daftar Nilai */}
          {activeQuiz.code && (
            <div className="panel noprint !max-w-none">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e9e4d4] pb-3 mb-3">
                <div>
                  <h2 className="!border-0 !pb-0 !mb-0.5">
                    Rekap Skor Siswa ({activeQuiz.submissions.length} Pengiriman)
                  </h2>
                  <p className="hint !mb-0">
                    Ambil hasil pengerjaan siswa dari server lalu sinkronkan ke kolom Formatif{' '}
                    <b>{activeQuiz.tpKey.toUpperCase()}</b> di Daftar Nilai Harian.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={fetchingScores}
                    className="btn sm"
                    onClick={handleFetchResults}
                  >
                    <RefreshCw className={`w-4 h-4 ${fetchingScores ? 'animate-spin' : ''}`} />
                    {fetchingScores ? 'Mengambil...' : 'Ambil / Segarkan Skor'}
                  </button>
                  <button
                    type="button"
                    className="btn sm primary"
                    onClick={handleSyncToGradeBook}
                  >
                    <BookOpenCheck className="w-4 h-4" />
                    Sinkronkan ke Formatif ({activeQuiz.tpKey.toUpperCase()})
                  </button>
                </div>
              </div>

              {activeQuiz.submissions.length === 0 ? (
                <div className="text-xs text-[#64736c] py-4 text-center">
                  Belum ada siswa yang mengirimkan jawaban. Bagikan link di atas lalu klik{' '}
                  <b>Ambil / Segarkan Skor</b>.
                </div>
              ) : (
                <div className="tw">
                  <table className="work">
                    <thead>
                      <tr>
                        <th className="c w-10">No</th>
                        <th>Nama Siswa</th>
                        <th>NISN</th>
                        <th className="c">Benar PG</th>
                        <th className="c">Skor PG</th>
                        <th className="c">Skor Total</th>
                        <th className="c">Status</th>
                        <th className="c">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeQuiz.submissions.map((sub, i) => (
                        <tr key={sub.id}>
                          <td className="c">{i + 1}</td>
                          <td className="font-semibold text-[#0b3c32]">{sub.studentName}</td>
                          <td className="font-mono text-xs">{sub.nisn || '-'}</td>
                          <td className="c">
                            {sub.pgCorrect}/{sub.pgTotal}
                          </td>
                          <td className="c font-semibold">{sub.pgScore}</td>
                          <td className="calc">{sub.totalScore}</td>
                          <td className="c">
                            <span
                              className={`badge ${sub.status === 'needs_essay_review' ? 'hots' : ''}`}
                            >
                              {sub.status === 'graded' ? 'Ternilai' : 'Perlu Nilai Esai'}
                            </span>
                          </td>
                          <td className="c">
                            {activeQuiz.questions.some((q) => q.type === 'esai') && (
                              <button
                                type="button"
                                className="btn sm"
                                onClick={() => {
                                  setEditingEssaySub(sub);
                                  setEssayScoresDraft({ ...sub.essayScores });
                                }}
                              >
                                Nilai Esai
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Modal/Panel Penilaian Esai */}
              {editingEssaySub && (
                <div className="mt-4 p-4 rounded-xl border border-[#126451] bg-[#f8faf5] space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-[#0b3c32]">
                      Penilaian Jawaban Esai: {editingEssaySub.studentName}
                    </h3>
                    <button
                      type="button"
                      className="btn sm"
                      onClick={() => setEditingEssaySub(null)}
                    >
                      Tutup
                    </button>
                  </div>
                  {activeQuiz.questions
                    .filter((q) => q.type === 'esai')
                    .map((q, idx) => (
                      <div key={q.id} className="p-3 rounded-lg bg-white border border-[#d9e2d9] space-y-2">
                        <div className="font-semibold text-xs text-[#0b3c32]">
                          Esai {idx + 1} (Maks {q.points} poin): {q.question}
                        </div>
                        <div className="text-xs bg-[#f7faf5] p-2 rounded border border-[#e7eadf] whitespace-pre-wrap">
                          <b>Jawaban Siswa:</b> {String(editingEssaySub.answers[q.id] || '(Kosong)')}
                        </div>
                        {q.essayRubric && (
                          <div className="text-[11px] text-[#64736c]">
                            <b>Rubrik:</b> {q.essayRubric}
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <label className="text-xs font-semibold">Berikan Poin (0–{q.points}):</label>
                          <input
                            type="number"
                            min={0}
                            max={q.points}
                            className="cell !w-20"
                            value={essayScoresDraft[q.id] ?? 0}
                            onChange={(e) =>
                              setEssayScoresDraft((prev) => ({
                                ...prev,
                                [q.id]: Math.max(0, Math.min(q.points, Number(e.target.value) || 0)),
                              }))
                            }
                          />
                        </div>
                      </div>
                    ))}
                  <div className="flex justify-end">
                    <button
                      type="button"
                      className="btn sm primary"
                      onClick={handleSaveEssayScores}
                    >
                      <Check className="w-4 h-4" /> Simpan Skor Esai
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Panel Editor Butir Soal */}
          <div className="panel noprint !max-w-none space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e9e4d4] pb-3">
              <h2 className="!border-0 !pb-0 !mb-0">
                Editor Soal ({activeQuiz.questions.length} Butir)
              </h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => handleAddQuestion('pg')}
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah PG
                </button>
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => handleAddQuestion('esai')}
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah Esai
                </button>
              </div>
            </div>

            {activeQuiz.questions.map((q, idx) => (
              <div
                key={q.id}
                className="p-4 rounded-xl border border-[#d9e2d9] bg-[#fffdf8] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-[#0b3c32]">Soal {idx + 1}</span>
                    <span className={`badge ${q.type === 'esai' ? 'hots' : ''}`}>
                      {q.type === 'pg' ? 'Pilihan Ganda' : 'Esai'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-[#64736c]">Poin:</label>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className="cell !w-16"
                      value={q.points}
                      onChange={(e) =>
                        handleUpdateQuestion(q.id, { points: Math.max(1, Number(e.target.value) || 10) })
                      }
                    />
                    <button
                      type="button"
                      className="btn sm danger"
                      onClick={() => handleDeleteQuestion(q.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <textarea
                  rows={2}
                  className="in text-sm"
                  placeholder="Tulis pertanyaan..."
                  value={q.question}
                  onChange={(e) => handleUpdateQuestion(q.id, { question: e.target.value })}
                />

                {q.type === 'pg' ? (
                  <div className="space-y-1.5">
                    {q.options.map((opt, oIdx) => (
                      <div key={oIdx} className="flex items-center gap-2">
                        <input
                          type="radio"
                          name={`ans_${q.id}`}
                          className="accent-[#126451]"
                          checked={q.correctAnswerIndex === oIdx}
                          onChange={() => handleUpdateQuestion(q.id, { correctAnswerIndex: oIdx })}
                          title="Tandai sebagai kunci jawaban benar"
                        />
                        <span className="text-xs font-bold w-5">
                          {String.fromCharCode(65 + oIdx)}.
                        </span>
                        <input
                          className="in text-xs !py-1.5"
                          value={opt}
                          onChange={(e) => {
                            const nextOpts = [...q.options];
                            nextOpts[oIdx] = e.target.value;
                            handleUpdateQuestion(q.id, { options: nextOpts });
                          }}
                        />
                      </div>
                    ))}
                    <input
                      className="in text-xs !py-1.5 mt-1"
                      placeholder="Pembahasan singkat (opsional)..."
                      value={q.explanation}
                      onChange={(e) => handleUpdateQuestion(q.id, { explanation: e.target.value })}
                    />
                  </div>
                ) : (
                  <input
                    className="in text-xs !py-1.5"
                    placeholder="Kunci / rubrik penilaian esai..."
                    value={q.essayRubric}
                    onChange={(e) => handleUpdateQuestion(q.id, { essayRubric: e.target.value })}
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
