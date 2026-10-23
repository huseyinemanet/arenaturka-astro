import {Accordion,AccordionItem,AccordionTrigger,AccordionContent} from './ui/accordion';
export default function PartnershipQuoteContent({scope,material,terms}:{scope:string;material:string;terms:string}){
 return <Accordion>{[['Kapsam ve hizmet kalemleri',scope],['Onaylanan makale metni',material],['Yayın, iptal ve iade koşulları',terms]].map(([title,content])=><AccordionItem key={title} value={title}><AccordionTrigger>{title}</AccordionTrigger><AccordionContent><p className="pa-preserve">{content}</p></AccordionContent></AccordionItem>)}</Accordion>;
}
