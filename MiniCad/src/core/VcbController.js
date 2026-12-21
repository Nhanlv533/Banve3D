// Ô nhập kích thước nhanh (VCB - Value Control Box) giống SketchUp:
// Người dùng gõ số bất cứ lúc nào khi đang kéo chuột (không cần click vào ô input), nhấn Enter để chốt.

export class VcbController {
  constructor(labelEl, valueEl, boxEl) {
    this.labelEl = labelEl;
    this.valueEl = valueEl;
    this.boxEl = boxEl;

    this.label = 'Kích thước';
    this.liveValue = '';
    this.buffer = '';
    this.isTyping = false;
    this.onSubmit = null; // (rawText: string) => boolean
    this.onCancelBuffer = null;

    this._render();
  }

  setLabel(label) {
    this.label = label || 'Kích thước';
    this._render();
  }

  setLiveValue(text) {
    this.liveValue = text ?? '';
    if (!this.isTyping) {
      this._render();
    }
  }

  clearTyping() {
    this.buffer = '';
    this.isTyping = false;
    this._render();
  }

  /**
   * Trả về true nếu VCB đã xử lý phím này.
   */
  handleKeyDown(e) {
    // Không bắt phím nếu đang gõ trong input / textarea / select
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return false;
    if (e.ctrlKey || e.metaKey || e.altKey) return false;

    const k = e.key;

    if (k === 'Enter') {
      if (this.isTyping && this.buffer.trim().length > 0) {
        const raw = this.buffer.trim();
        this.clearTyping();
        if (typeof this.onSubmit === 'function') {
          this.onSubmit(raw);
        }
        e.preventDefault();
        return true;
      }
      return false;
    }

    if (k === 'Escape') {
      if (this.isTyping) {
        this.clearTyping();
        if (typeof this.onCancelBuffer === 'function') this.onCancelBuffer();
        e.preventDefault();
        return true;
      }
      return false;
    }

    if (k === 'Backspace') {
      if (this.isTyping) {
        this.buffer = this.buffer.slice(0, -1);
        if (this.buffer.length === 0) this.isTyping = false;
        this._render();
        e.preventDefault();
        return true;
      }
      return false;
    }

    // Các ký tự hợp lệ cho VCB: số, dấu chấm, dấu phẩy, chấm phẩy, dấu âm, nhân/chia mảng (*, /, x), và "mm" khi đang gõ số
    const isMmSuffix = this.isTyping && /^[mM]$/.test(k);
    if (/^[0-9.,;\-*/xX]$/.test(k) || isMmSuffix) {
      if (!this.isTyping && (k === '.' || k === ',' || k === ';')) {
        return false;
      }
      this.isTyping = true;
      this.buffer += k;
      this._render();
      e.preventDefault();
      return true;
    }

    return false;
  }

  _render() {
    if (this.labelEl) this.labelEl.textContent = this.label;
    if (this.valueEl) {
      this.valueEl.textContent = this.isTyping ? this.buffer : (this.liveValue || '—');
    }
    if (this.boxEl) {
      this.boxEl.classList.toggle('vcb-typing', this.isTyping);
    }
  }

  // --- Bộ phân tích chuỗi nhập VCB chuẩn mm ---
  static parseLengthMm(raw) {
    const cleaned = String(raw || '').trim().replace(/mm$/i, '').replace(',', '.');
    const val = Number(cleaned);
    return Number.isFinite(val) ? val : null;
  }

  static parsePairMm(raw) {
    const str = String(raw || '').trim();
    const parts = str.includes(';') ? str.split(';') : str.split(',');
    if (parts.length !== 2) return null;
    const a = Number(parts[0].trim());
    const b = Number(parts[1].trim());
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return [a, b];
  }

  static parseArraySpec(raw) {
    const m = String(raw || '').trim().match(/^([*xX/])(\d+)$/);
    if (!m) return null;
    const count = parseInt(m[2], 10);
    if (!Number.isFinite(count) || count < 1) return null;
    return { mode: m[1] === '/' ? 'divide' : 'multiply', count };
  }
}
