import React, { useState } from 'react';
import { Pipette, Plus, Sparkles, X } from 'lucide-react';
import { hexToRgb, rgbToHex, type RGB, type SuggestedPalette } from '../engine/types';
import type { COPY } from '../i18n';

interface PalettePanelProps {
  suggestedPalettes: SuggestedPalette[];
  customPalette: RGB[];
  onSelectPalette: (colors: RGB[]) => void;
  onGenerateExactK: (k: number) => void;
  onUpdateColor: (idx: number, color: RGB) => void;
  onAddColor: () => void;
  onRemoveColor: (idx: number) => void;
  eyedropperActive: boolean;
  onToggleEyedropper: () => void;
  t: (typeof COPY)['vi'] | (typeof COPY)['en'];
}

export const PalettePanel: React.FC<PalettePanelProps> = ({
  suggestedPalettes,
  customPalette,
  onSelectPalette,
  onGenerateExactK,
  onUpdateColor,
  onAddColor,
  onRemoveColor,
  eyedropperActive,
  onToggleEyedropper,
  t,
}) => {
  const activeCount = customPalette.length;
  const [sliderK, setSliderK] = useState(32);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Quick exact K slider (2..64 colors) */}
      <div className="field">
        <div className="field-row">
          <span>Tạo nhanh số màu (2–64)</span>
          <strong>{sliderK} màu</strong>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="range"
            min={2}
            max={64}
            value={sliderK}
            onChange={(e) => setSliderK(Number(e.target.value))}
          />
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ flexShrink: 0 }}
            onClick={() => onGenerateExactK(sliderK)}
          >
            <Sparkles size={12} />
            Áp dụng
          </button>
        </div>
      </div>

      {/* Suggested Palettes 2 -> 64 */}
      <div className="field">
        <div className="field-row">
          <span>{t.suggestedPalettes}</span>
        </div>
        <div className="suggested-palettes" style={{ maxHeight: 230 }}>
          {suggestedPalettes.map((pal) => {
            const isSelected =
              pal.count === activeCount &&
              pal.colors.every(
                (c, i) => customPalette[i] && rgbToHex(c) === rgbToHex(customPalette[i])
              );
            const compact = pal.count > 16;
            return (
              <button
                key={pal.count}
                type="button"
                className={`palette-row ${isSelected ? 'selected' : ''}`}
                onClick={() => {
                  setSliderK(pal.count);
                  onSelectPalette(pal.colors);
                }}
              >
                <span className="palette-count">{pal.count}</span>
                <div className="swatch-strip" style={{ gap: compact ? 2 : 3 }}>
                  {pal.colors.map((c, idx) => (
                    <span
                      key={idx}
                      className="swatch"
                      style={{
                        backgroundColor: rgbToHex(c),
                        width: compact ? 11 : 16,
                        height: compact ? 11 : 16,
                        borderRadius: compact ? 2 : 4,
                      }}
                      title={rgbToHex(c)}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Palette Editor */}
      <div className="field">
        <div className="field-row">
          <span>
            {t.customPalette} ({customPalette.length})
          </span>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              className={`btn btn-sm ${eyedropperActive ? 'btn-primary' : ''}`}
              onClick={onToggleEyedropper}
            >
              <Pipette size={12} />
              {t.pickFromImage}
            </button>
            <button type="button" className="btn btn-sm" onClick={onAddColor}>
              <Plus size={12} />
              {t.addColor}
            </button>
          </div>
        </div>

        <div className="custom-swatches" style={{ maxHeight: 145, overflowY: 'auto' }}>
          {customPalette.map((c, idx) => (
            <div key={idx} className="custom-swatch-chip">
              <input
                type="color"
                value={rgbToHex(c)}
                onChange={(e) => onUpdateColor(idx, hexToRgb(e.target.value))}
                title={rgbToHex(c)}
              />
              {customPalette.length > 2 && (
                <button
                  type="button"
                  className="swatch-remove"
                  onClick={() => onRemoveColor(idx)}
                  title="Remove color"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
