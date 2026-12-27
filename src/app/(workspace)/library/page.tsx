import { redirect } from 'next/navigation';

export default function LibraryRedirectPage() {
  redirect('/policy?tab=disclosures');
}
