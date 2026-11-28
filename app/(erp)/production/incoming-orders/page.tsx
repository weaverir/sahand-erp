import OrderDesk from "@/components/orders/order-desk";
export default function Page({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  return <OrderDesk desk="production" searchParams={searchParams}/>;
}
