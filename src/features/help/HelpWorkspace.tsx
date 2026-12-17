import { useEffect, useMemo, useState } from "react";
import type { UserRole } from "../../types/crm";

export type HelpNavigateTarget =
  | "dashboard"
  | "communication"
  | "leads"
  | "dataOps"
  | "tasks"
  | "documents"
  | "studentNotes"
  | "checklist"
  | "financeCustomers"
  | "financeSales"
  | "users"
  | "settings"
  | "backup"
  | "activity";

type HelpTopic = {
  id: string;
  title: string;
  group: string;
  roles: UserRole[] | "all";
  summary: string;
  steps?: string[];
  notes?: string[];
  goTo?: { tab: HelpNavigateTarget; label: string };
};

const RELEASES_URL = "https://github.com/cinrar/KuluckaCRM/releases/latest";

const TOPICS: HelpTopic[] = [
  {
    id: "start",
    title: "İlk gün",
    group: "Başlangıç",
    roles: "all",
    summary: "Giriş yaptıktan sonra Dashboard’dan başlayın. Kartlar bugünkü işi gösterir; tıklayınca ilgili ekran açılır.",
    steps: [
      "Üst menüden Günlük → Dashboard’a bakın.",
      "Adaylar → + Yeni Aday ile kayıt açın (Ctrl+N / ⌘N).",
      "Görüşmeyi İletişim merkezine yazın; yalnızca telefonda bırakmayın.",
    ],
    goTo: { tab: "dashboard", label: "Dashboard’a git" },
  },
  {
    id: "nav",
    title: "Menü ve kısayollar",
    group: "Başlangıç",
    roles: "all",
    summary: "Üstteki gruplar (Günlük, Aday, Operasyon…) alt sekmeleri değiştirir. Komut paleti ile ekran veya aday arayabilirsiniz.",
    steps: [
      "Ctrl+K / ⌘K: komut paleti",
      "Ctrl+N / ⌘N: yeni aday",
      "F1: bu yardım ekranı",
    ],
  },
  {
    id: "leads",
    title: "Aday eklemek ve bulmak",
    group: "Günlük iş",
    roles: "all",
    summary: "Aday kendi şubenize yazılır. Öğretmen yeni adayı kendisine atar. Listeden ada, telefona veya programa göre arayın.",
    steps: [
      "Aday → Adaylar → + Yeni Aday.",
      "Ad soyad ve program yeter; telefon sonra düzeltilebilir.",
      "Aday kartından evrak, not ve checklist’e geçebilirsiniz.",
    ],
    goTo: { tab: "leads", label: "Adaylara git" },
  },
  {
    id: "comms",
    title: "İletişim ve randevu",
    group: "Günlük iş",
    roles: "all",
    summary: "Her önemli arama, WhatsApp veya görüşme için kayıt açın. Takip tarihi Dashboard’da görünür.",
    steps: [
      "Günlük → İletişim merkezi.",
      "Adayı seçin, sonucu işaretleyin (ulaşıldı, randevu, tekrar ara).",
      "Randevu için tarih/saat verin; çakışma uyarısını dikkate alın.",
    ],
    goTo: { tab: "communication", label: "İletişim merkezine git" },
  },
  {
    id: "ops",
    title: "Görev, evrak, not, checklist",
    group: "Günlük iş",
    roles: "all",
    summary: "Operasyon menüsü aday sürecini belgeler. Görevlere sorumlu öğretmen atanabilir.",
    goTo: { tab: "tasks", label: "Görevlere git" },
  },
  {
    id: "roles",
    title: "Kim neyi görür",
    group: "Hesap",
    roles: "all",
    summary: "Öğretmen kendi adaylarıyla çalışır. Şube yöneticisi şubenin tamamını ve finansı görür. Merkez tüm şubeleri görür.",
    notes: [
      "Finans menüsü yoksa öğretmen hesabındasınızdır.",
      "Görünmeyen bir aday başka öğretmene veya başka şubeye ait olabilir.",
    ],
  },
  {
    id: "update",
    title: "Güncelleme",
    group: "Kurulum",
    roles: "all",
    summary: "Windows’ta uygulamayı kapatıp açın; güncelleme gelince Şimdi güncelle deyin. Mac’te DMG’yi Applications’a koyup Cmd+Q ile eskisini kapatın.",
    notes: [
      "Eski tek dosya (portable) exe otomatik güncelleme almaz. Setup ile kurun.",
      "Mac’te kırmızı kapatma tuşu uygulamayı kapatmaz; Cmd+Q kullanın.",
    ],
  },
  {
    id: "trouble",
    title: "Sık sorunlar",
    group: "Kurulum",
    roles: "all",
    summary: "Giriş olmuyorsa interneti ve kullanıcı adını kontrol edin. Mac açılmıyorsa Sistem Ayarları → Gizlilik ve Güvenlik → Yine de Aç.",
    notes: [
      "Şifre unutulursa merkeze yazın; şubede sıfırlanmaz.",
      "Yanlış şubeye düşen aday için merkeze bildirin.",
    ],
  },
  {
    id: "users",
    title: "Öğretmen hesabı açmak",
    group: "Şube yönetimi",
    roles: ["branch_manager", "admin"],
    summary: "Yalnızca kendi şubenize öğretmen ekleyebilirsiniz. Şifreyi öğretmene ayrıca iletin.",
    goTo: { tab: "users", label: "Kullanıcılara git" },
  },
  {
    id: "excel",
    title: "Excel ile aday yüklemek",
    group: "Şube yönetimi",
    roles: ["branch_manager", "admin"],
    summary: "Aday → Veri’den Excel seçin. İsim ve program yeter. Telefon yoksa geçici 555 numarası yazılır; öğretmen düzeltir.",
    goTo: { tab: "dataOps", label: "Veri ekranına git" },
  },
  {
    id: "finance",
    title: "Satış, tahsilat, cari",
    group: "Finans",
    roles: ["branch_manager", "admin"],
    summary: "Finans → Cari / Aday Finans. Öğrenciyi seçin; formlar Yeni satış, Tahsilat ve İade ile açılır.",
    steps: [
      "Yeni satış: taslak oluşturun, ardından ödeme planını onaylayın.",
      "Para gelince Tahsilat; gerekirse İade.",
      "Yanlış satış: Sil (çöp kutusu). Geri almak için Satışlar → Çöp kutusu.",
      "Onaylı satışı listeden Düzenle ile güncelleyin. Net tutar tahsilattan küçük olamaz.",
    ],
    goTo: { tab: "financeCustomers", label: "Cari ekranına git" },
  },
  {
    id: "sales",
    title: "Satış listesi",
    group: "Finans",
    roles: ["branch_manager", "admin"],
    summary: "Tüm satışları durum ve çöp kutusu filtresiyle görürsünüz. Düzenle, planı onayla ve sil burada da vardır.",
    goTo: { tab: "financeSales", label: "Satışlara git" },
  },
  {
    id: "admin",
    title: "Merkez: şube ve ayarlar",
    group: "Merkez",
    roles: ["admin"],
    summary: "Yeni şehri Ayarlar’dan ekleyin, kullanıcıyı o şubeye atayın. Yedekleme yalnızca merkezdedir.",
    goTo: { tab: "settings", label: "Ayarlara git" },
  },
];

const topicVisible = (topic: HelpTopic, role: UserRole) =>
  topic.roles === "all" || topic.roles.includes(role);

const matchesQuery = (topic: HelpTopic, query: string) => {
  if (!query) {
    return true;
  }
  const haystack = [topic.title, topic.group, topic.summary, ...(topic.steps || []), ...(topic.notes || [])]
    .join(" ")
    .toLocaleLowerCase("tr-TR");
  return haystack.includes(query);
};

const openDownloadPage = () => {
  const desktop = window.crmDesktop;
  if (desktop?.openExternal) {
    void desktop.openExternal(RELEASES_URL);
    return;
  }
  window.open(RELEASES_URL, "_blank", "noopener,noreferrer");
};

type HelpWorkspaceProps = {
  role: UserRole;
  roleLabel: string;
  displayName: string;
  branchName?: string | null;
  onNavigate: (tab: HelpNavigateTarget) => void;
};

export const HelpWorkspace = ({
  role,
  roleLabel,
  displayName,
  branchName,
  onNavigate,
}: HelpWorkspaceProps) => {
  const [query, setQuery] = useState("");
  const [topicId, setTopicId] = useState("start");
  const normalizedQuery = query.trim().toLocaleLowerCase("tr-TR");

  const topics = useMemo(
    () => TOPICS.filter((topic) => topicVisible(topic, role) && matchesQuery(topic, normalizedQuery)),
    [role, normalizedQuery],
  );

  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, HelpTopic[]>();
    for (const topic of topics) {
      if (!map.has(topic.group)) {
        order.push(topic.group);
        map.set(topic.group, []);
      }
      map.get(topic.group)?.push(topic);
    }
    return order.map((group) => ({ group, items: map.get(group) || [] }));
  }, [topics]);

  useEffect(() => {
    if (topics.length === 0) {
      return;
    }
    if (!topics.some((topic) => topic.id === topicId)) {
      setTopicId(topics[0].id);
    }
  }, [topics, topicId]);

  const active = topics.find((topic) => topic.id === topicId) || topics[0] || null;

  return (
    <section className="help-workspace" aria-label="Yardım">
      <article className="card help-hero">
        <div>
          <h2>Yardım</h2>
          <p className="subtext">
            {displayName} · {roleLabel}
            {branchName ? ` · ${branchName}` : " · Merkez"}
          </p>
        </div>
        <p className="help-hero-hint">F1 ile buraya dönebilirsiniz. Arama kutusu konuları anında süzer.</p>
      </article>

      <div className="help-layout">
        <aside className="card help-nav">
          <label className="help-search">
            Konu ara
            <input
              type="search"
              value={query}
              placeholder="Örn. tahsilat, randevu, güncelleme"
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
            />
          </label>
          {groups.length === 0 ? (
            <p className="subtext">Eşleşen konu yok. Aramayı sadeleştirin.</p>
          ) : (
            groups.map((group) => (
              <div key={group.group} className="help-nav-group">
                <p className="help-nav-label">{group.group}</p>
                {group.items.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    className={topic.id === active?.id ? "active" : ""}
                    onClick={() => setTopicId(topic.id)}
                  >
                    {topic.title}
                  </button>
                ))}
              </div>
            ))
          )}
        </aside>

        {active ? (
          <article className="card help-article">
            <p className="help-kicker">{active.group}</p>
            <h2>{active.title}</h2>
            <p>{active.summary}</p>
            {active.steps && active.steps.length > 0 ? (
              <ol>
                {active.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            ) : null}
            {active.notes && active.notes.length > 0 ? (
              <ul className="help-notes">
                {active.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            ) : null}
            <div className="help-actions">
              {active.goTo ? (
                <button type="button" onClick={() => onNavigate(active.goTo!.tab)}>
                  {active.goTo.label}
                </button>
              ) : null}
              {active.id === "update" ? (
                <button type="button" className="secondary" onClick={openDownloadPage}>
                  Kurulum sayfasını aç
                </button>
              ) : null}
            </div>
          </article>
        ) : null}
      </div>
    </section>
  );
};
