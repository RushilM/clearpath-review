import { redirect } from 'next/navigation';

export default function RatesRedirectPage() {
  redirect('/policy?tab=rates');
}
