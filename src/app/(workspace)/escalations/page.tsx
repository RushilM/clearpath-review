import { redirect } from 'next/navigation';

export default function EscalationsRedirectPage() {
  redirect('/queue?view=legal');
}
