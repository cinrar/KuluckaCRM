export const COMM_CHANNEL_LABELS: Record<string, string> = {
  Telefon: "Telefon",
  "Gelen Arama": "Gelen arama",
  "Giden Arama": "Giden arama",
  WhatsApp: "WhatsApp",
  SMS: "SMS",
  "E-posta": "E-posta",
  "Yuz Yuze Gorusme": "Yüz yüze görüşme",
  "Online Gorusme": "Online görüşme",
  Toplanti: "Toplantı",
  Diger: "Diğer",
};

export const COMM_OUTCOME_LABELS: Record<string, string> = {
  Ulasildi: "Ulaşıldı",
  Ulasilamadi: "Ulaşılamadı",
  Mesgul: "Meşgul",
  "Geri donus yapacak": "Geri dönüş yapacak",
  Olumlu: "Olumlu",
  Olumsuz: "Olumsuz",
  "Randevu olusturuldu": "Randevu oluşturuldu",
};

export const COMM_ACTION_LABELS: Record<string, string> = {
  "Tekrar ara": "Tekrar ara",
  Randevu: "Randevu",
  "Evrak iste": "Evrak iste",
  "Teklif gonder": "Teklif gönder",
  "Odeme takibi": "Ödeme takibi",
  "Basvuru takibi": "Başvuru takibi",
  "Geri donus bekleniyor": "Geri dönüş bekleniyor",
  Diger: "Diğer",
};

export const APPT_KIND_LABELS: Record<string, string> = {
  "Ilk Gorusme": "İlk görüşme",
  "Danismanlik Gorusmesi": "Danışmanlık görüşmesi",
  "Universite Gorusmesi": "Üniversite görüşmesi",
  "Vize Gorusmesi": "Vize görüşmesi",
  "Evrak Gorusmesi": "Evrak görüşmesi",
  "Odeme Gorusmesi": "Ödeme görüşmesi",
  "Online Gorusme": "Online görüşme",
  "Telefon Gorusmesi": "Telefon görüşmesi",
  Diger: "Diğer",
};

export const APPT_STATUS_LABELS: Record<string, string> = {
  planlandi: "Planlandı",
  onay_bekliyor: "Onay bekliyor",
  onaylandi: "Onaylandı",
  gorusme_basladi: "Görüşme başladı",
  tamamlandi: "Tamamlandı",
  iptal: "İptal edildi",
  gelmedi: "Gelmedi",
  ertelendi: "Ertelendi",
};

export const labelOf = (value: string, map: Record<string, string>) => map[value] || value;

export const formatTime = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
};

export const formatDateTime = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const phoneDigits = (phone: string) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) {
    return "";
  }
  if (digits.startsWith("90") && digits.length >= 12) {
    return digits;
  }
  if (digits.startsWith("0") && digits.length >= 10) {
    return `90${digits.slice(1)}`;
  }
  return digits;
};

export const outcomesForChannel = (channel: string) => {
  if (channel === "WhatsApp" || channel === "SMS" || channel === "E-posta") {
    return ["Ulasildi", "Geri donus yapacak", "Olumlu", "Olumsuz", "Randevu olusturuldu"];
  }
  if (channel === "Yuz Yuze Gorusme" || channel === "Online Gorusme" || channel === "Toplanti") {
    return ["Olumlu", "Olumsuz", "Geri donus yapacak", "Randevu olusturuldu"];
  }
  return ["Ulasildi", "Ulasilamadi", "Mesgul", "Geri donus yapacak", "Olumlu", "Olumsuz", "Randevu olusturuldu"];
};
