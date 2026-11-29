import type { Metadata } from "next";

import { MasterDataView } from "@/apps/admin/components/master-data-view";

export const metadata: Metadata = {
  title: "Master data",
};

export default function AdminMasterDataPage() {
  return <MasterDataView />;
}
