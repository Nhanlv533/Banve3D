// Hệ thống Hoàn tác / Làm lại (Undo / Redo) theo Command Pattern (tương đương start_operation / commit_operation)

export class CommandStack {
  constructor(maxSize = 100) {
    this.maxSize = maxSize;
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit() {
    const info = this.getState();
    this.listeners.forEach((fn) => fn(info));
  }

  execute(command) {
    if (!command || typeof command.execute !== 'function') return;
    command.execute();
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxSize) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.emit();
  }

  undo() {
    if (this.undoStack.length === 0) return null;
    const cmd = this.undoStack.pop();
    if (typeof cmd.undo === 'function') cmd.undo();
    this.redoStack.push(cmd);
    this.emit();
    return cmd;
  }

  redo() {
    if (this.redoStack.length === 0) return null;
    const cmd = this.redoStack.pop();
    if (typeof cmd.execute === 'function') cmd.execute();
    this.undoStack.push(cmd);
    this.emit();
    return cmd;
  }

  clear() {
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.emit();
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  canRedo() {
    return this.redoStack.length > 0;
  }

  getState() {
    const lastUndo = this.undoStack[this.undoStack.length - 1];
    const lastRedo = this.redoStack[this.redoStack.length - 1];
    return {
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      undoLabel: lastUndo ? lastUndo.label : '',
      redoLabel: lastRedo ? lastRedo.label : '',
      count: this.undoStack.length,
    };
  }
}
