import React, { useEffect, useRef, useState } from 'react';
import { Building2, Trash2, Upload, X } from 'lucide-react';
import type { CompanyProfile } from '../types/operations';
import { useLanguage } from '../i18n/LanguageContext';

interface CompanyInfoModalProps {
  isOpen: boolean;
  companyProfile: CompanyProfile;
  onUpdateCompanyProfile: (profile: CompanyProfile) => void;
  onClose: () => void;
}

export const CompanyInfoModal: React.FC<CompanyInfoModalProps> = ({
  isOpen,
  companyProfile,
  onUpdateCompanyProfile,
  onClose,
}) => {
  const { tr } = useLanguage();
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const updateField = (patch: Partial<CompanyProfile>) => {
    onUpdateCompanyProfile({ ...companyProfile, ...patch });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);

    if (!file.type.startsWith('image/')) {
      setLogoError(
        tr('Please choose a PNG, JPG, WebP, or SVG image.', 'Selecione uma imagem PNG, JPG, WebP ou SVG.')
      );
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setLogoError(
          tr('Unable to read the selected logo image.', 'Não foi possível ler a imagem do logótipo selecionada.')
        );
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxW = 240;
        const maxH = 80;
        const scale = Math.min(maxW / (img.width || maxW), maxH / (img.height || maxH), 1);
        const w = Math.max(16, Math.round((img.width || maxW) * scale));
        const h = Math.max(16, Math.round((img.height || maxH) * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setLogoError(tr('Could not process logo image.', 'Não foi possível processar a imagem do logótipo.'));
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const pngDataUrl = canvas.toDataURL('image/png');
        if (pngDataUrl.length > 240_000) {
          setLogoError(
            tr('Logo is too detailed. Please use a simpler image.', 'O logótipo é demasiado detalhado. Utilize uma imagem mais simples.')
          );
          return;
        }
        updateField({ logoDataUrl: pngDataUrl });
      };
      img.onerror = () => {
        setLogoError(tr('Invalid image format. Try PNG or JPG.', 'Formato de imagem inválido. Tente PNG ou JPG.'));
      };
      img.src = dataUrl;
    };
    reader.onerror = () => {
      setLogoError(tr('Failed to read image file.', 'Falha ao ler o ficheiro de imagem.'));
    };
    reader.readAsDataURL(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="company-info-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-blue-700 shrink-0" />
            <div className="min-w-0">
              <h3 id="company-info-modal-title" className="text-sm font-semibold text-slate-900">
                {tr('Company Info & Report Branding', 'Dados da Empresa e Cabeçalho de Relatórios')}
              </h3>
              <p className="text-[11px] text-slate-500 truncate">
                {tr(
                  'Included automatically in exported Excel and printed report headers',
                  'Incluído automaticamente nos relatórios Excel exportados e cabeçalhos impressos'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-900 rounded shrink-0"
            aria-label={tr('Close company info dialog', 'Fechar janela de dados da empresa')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5 overflow-y-auto">
          <div>
            <label
              htmlFor="org-company-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {tr('Company Name', 'Nome da Empresa')}
            </label>
            <input
              id="org-company-name"
              type="text"
              value={companyProfile.companyName}
              onChange={(e) => updateField({ companyName: e.target.value })}
              placeholder={tr('e.g. CAB Telecommunications', 'ex.: CAB Telecomunicações')}
              className="w-full min-h-[38px] px-3 py-1.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <label
              htmlFor="org-department-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {tr('Department', 'Departamento')}
            </label>
            <input
              id="org-department-name"
              type="text"
              value={companyProfile.departmentName}
              onChange={(e) => updateField({ departmentName: e.target.value })}
              placeholder={tr('e.g. Technical Department', 'ex.: Departamento Técnico')}
              className="w-full min-h-[38px] px-3 py-1.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <label
              htmlFor="org-contact-info"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              {tr('Address / Contact Line', 'Morada / Linha de Contacto')}
            </label>
            <input
              id="org-contact-info"
              type="text"
              value={companyProfile.contactInfo}
              onChange={(e) => updateField({ contactInfo: e.target.value })}
              placeholder={tr('e.g. HQ Operations · ops@company.com', 'ex.: Operações Sede · ops@empresa.com')}
              className="w-full min-h-[38px] px-3 py-1.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:border-blue-700"
            />
          </div>

          <div className="pt-2 border-t border-slate-100 space-y-2">
            <span className="block text-xs font-medium text-slate-700">
              {tr('Company Logo', 'Logótipo da Empresa')}
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              {companyProfile.logoDataUrl ? (
                <img
                  src={companyProfile.logoDataUrl}
                  alt={tr('Company logo preview', 'Pré-visualização do logótipo da empresa')}
                  className="h-10 max-w-[140px] object-contain border border-slate-200 rounded bg-slate-50 px-2 py-1"
                />
              ) : (
                <div className="h-10 px-3 flex items-center text-xs text-slate-400 border border-dashed border-slate-300 rounded bg-slate-50">
                  {tr('No logo uploaded', 'Nenhum logótipo carregado')}
                </div>
              )}

              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {companyProfile.logoDataUrl
                    ? tr('Replace Logo', 'Substituir Logótipo')
                    : tr('Upload Logo', 'Carregar Logótipo')}
                </span>
              </button>

              {companyProfile.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setLogoError(null);
                    updateField({ logoDataUrl: null });
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{tr('Remove', 'Remover')}</span>
                </button>
              )}
            </div>

            {logoError && (
              <p className="text-xs font-medium text-red-700">{logoError}</p>
            )}
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] px-4 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md"
          >
            {tr('Done', 'Concluído')}
          </button>
        </div>
      </div>
    </div>
  );
};
