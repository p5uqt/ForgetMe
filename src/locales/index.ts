let language = "ru";
export const locale = () =>
  language === "uk" ? "uk-UA" : language === "en" ? "en-US" : "ru-RU";
export function setLanguage(lang: string) {
  language = lang;
  if (typeof document !== "undefined") document.documentElement.lang = lang;
}
export function t(ru: string, uk: string, en: string) {
  return language === "uk" ? uk : language === "en" ? en : ru;
}
export const kinds = () =>
  ({
    image: t("Изображения", "Зображення", "Images"),
    video: t("Видео", "Відео", "Video"),
    audio: t("Аудио", "Аудіо", "Audio"),
    document: t("Документы", "Документи", "Documents"),
    archive: t("Архивы", "Архіви", "Archives"),
    code: t("Код", "Код", "Code"),
    other: t("Другое", "Інше", "Other"),
  }) as Record<string, string>;
export const actions = () =>
  ({
    keep: t("Оставить", "Залишити", "Keep"),
    favorite: t("В избранное", "В обране", "Favorite"),
    pending: t("В очередь удаления", "До черги видалення", "Queue for trash"),
    later: t("Отложить", "Відкласти", "Later"),
    capsule: t("Капсула времени", "Капсула часу", "Time capsule"),
    trash: t("В корзине", "У кошику", "Trashed"),
    restore: t("Восстановлено", "Відновлено", "Restored"),
    clear: t("Снять отметку", "Зняти позначку", "Clear"),
    undo: t("Отменено", "Скасовано", "Undone"),
  }) as Record<string, string>;
