import * as React from "react";

import { cn } from "@/lib/utils/cn";

/**
 * Table primitives.
 *
 * The wrapper owns horizontal overflow so wide tables scroll inside their own
 * container rather than pushing the page sideways.
 */
function Table({ className, ...props }: React.HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="w-full scrollbar-thin overflow-x-auto">
      <table className={cn("w-full caption-bottom text-sm", className)} {...props} />
    </div>
  );
}

function TableHeader({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("[&_tr]:border-border [&_tr]:border-b", className)} {...props} />;
}

function TableBody({ className, ...props }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&_tr:last-child]:border-0", className)} {...props} />;
}

function TableRow({
  className,
  ...props
}: React.HTMLAttributes<HTMLTableRowElement> & { ref?: React.Ref<HTMLTableRowElement> }) {
  return (
    <tr
      className={cn(
        // Hover and selected styling live in globals.css, where the hover is
        // gated behind a fine pointer. Duplicating `hover:bg-muted/50` here
        // reintroduced the ungated version and overrode the gated one on touch.
        "border-border border-b",
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={cn(
        // Sentence case, not uppercase. Uppercase strips the word-shape that
        // makes a header scannable and reads as shouting; on a table with nine
        // columns, nine shouts cancel out. `type-label` carries the weight and
        // muted colour that separate a header from its data instead.
        "type-label h-10 px-4 text-left align-middle whitespace-nowrap",
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-4 py-3 align-middle", className)} {...props} />;
}

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell };
