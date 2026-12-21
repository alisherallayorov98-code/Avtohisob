import { useData } from '../context/DataContext';
import BalancePage from './BalancePage';

function BankBal({ lang }) {
  return <BalancePage lang={lang} type="bank" title="Bank qoldig'i" color="#0a4a8c" />;
}
export default BankBal;
