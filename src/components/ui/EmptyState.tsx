"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
export function EmptyState({ title, description }: { title: string; description: string }) {
  const ui = useTranslations();
 return <div className="empty-state"><span className="empty-mark">⌂</span><h3>{ui(title)}</h3><p>{ui(description)}</p></div>; }