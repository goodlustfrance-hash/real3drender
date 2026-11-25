"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import type { ReactNode } from "react";
export function PageHeader({ eyebrow, title, description, action, translateTitle = true }: { eyebrow?: string; title: string; description?: string; action?: ReactNode; translateTitle?: boolean }) {
  const ui = useTranslations();
 return <header className="page-header"><div><p className="eyebrow">{ui(eyebrow)}</p><h1>{translateTitle ? ui(title) : title}</h1>{description && <p className="page-description">{ui(description)}</p>}</div>{action}</header>; }