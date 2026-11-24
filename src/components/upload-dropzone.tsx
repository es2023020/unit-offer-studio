import * as React from "react";
import { useId, useState, type DragEvent } from "react";
import { Upload } from "lucide-react";

export function UploadDropzone({
  accept,
  multiple = false,
  disabled = false,
  title,
  hint,
  onFiles,
  className = "",
}: {
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
  title: string;
  hint: string;
  onFiles: (files: FileList) => void;
  className?: string;
}) {
  const inputId = useId();
  const [dragging, setDragging] = useState(false);

  function handleDragOver(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    if (!disabled) setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    if (event.dataTransfer.files?.length) {
      onFiles(event.dataTransfer.files);
    }
  }

  return (
    <label
      className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 text-center transition-colors ${
        disabled ? "pointer-events-none opacity-60" : ""
      } ${
        dragging
          ? "border-primary bg-primary/10"
          : "border-border/90 bg-muted/20 hover:border-primary/50 hover:bg-muted/35"
      } ${className}`}
      htmlFor={inputId}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <input
        accept={accept}
        className="sr-only"
        disabled={disabled}
        id={inputId}
        multiple={multiple}
        onChange={(event) => {
          if (event.target.files?.length) {
            onFiles(event.target.files);
          }
          event.target.value = "";
        }}
        type="file"
      />
      <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
        <Upload aria-hidden="true" className="size-4" />
      </span>
      <span className="mt-2.5 text-sm font-medium text-foreground">{title}</span>
      <span className="mt-0.5 text-xs text-muted-foreground">{hint}</span>
    </label>
  );
}
