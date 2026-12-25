"use client";
export function SelectAll({ name = "ids" }: { name?: string }) {
  return (
    <label className="flex items-center gap-2 pr-2">
      <input
        type="checkbox"
        className="size-4 accent-action"
        onChange={(e) => {
          for (const b of e.currentTarget.form?.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`) ?? []) b.checked = e.currentTarget.checked;
        }}
      />
      Tick all
    </label>
  );
}
