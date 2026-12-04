import { categoryColors } from '@todo/shared';
import { useState } from 'react';

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="color-picker">
      <button
        type="button"
        className="swatch"
        style={{ background: value }}
        aria-label="색상 선택"
        onClick={() => setOpen((v) => !v)}
      />
      {open && (
        <div className="palette">
          {categoryColors.map((c) => (
            <button
              key={c}
              type="button"
              className={`swatch ${c === value ? 'selected' : ''}`}
              style={{ background: c }}
              aria-label={c}
              onClick={() => {
                onChange(c);
                setOpen(false);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
