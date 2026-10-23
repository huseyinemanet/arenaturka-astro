import {IconClockOutline12} from 'nucleo-ui-outline-12/components/IconClockOutline12';
import {IconFileOutline12} from 'nucleo-ui-outline-12/components/IconFileOutline12';
import {IconShieldOutline12} from 'nucleo-ui-outline-12/components/IconShieldOutline12';
import {NUCLEO_STROKE_WIDTH} from '../lib/nucleo-manifest.mjs';
import {Accordion, AccordionItem, AccordionTrigger, AccordionContent} from './ui/accordion';
const questionIcons = [IconClockOutline12, IconFileOutline12, IconShieldOutline12];
const questions = [
 ['Başvuru yaptıktan sonra ne olur?', 'Talebinizi ve materyallerinizi inceleriz. Uygun içerik için kapsamı, yayın tarihini ve KDV dahil toplam bedeli içeren bir teklif paylaşırız. Kabulünüzden sonra ödeme bağlantısı iletiriz.'],
 ['Ödeme ve fatura nasıl işliyor?', 'Başvuruda kart bilgisi istemeyiz. Onaylanan teklifin ödemesi, ödeme kuruluşunun güvenli sayfasında yapılır. Faturanız ayrıca düzenlenir.'],
 ['Her başvuru yayımlanır mı?', 'Hayır. Editoryal uygunluğu, içerik haklarını ve yayın takvimini kontrol ediyoruz. Ücretli içerikler de bu değerlendirmeden geçer.'],
];
export default function PartnershipFAQ(){
 return <Accordion>{questions.map(([question,answer],index)=>{const QuestionIcon=questionIcons[index];return <AccordionItem key={question} value={index}><AccordionTrigger className="aria-expanded:pb-1"><span className="partnership-faq-question"><QuestionIcon width={18} height={18} strokeWidth={NUCLEO_STROKE_WIDTH} aria-hidden="true"/>{question}</span></AccordionTrigger><AccordionContent><p>{answer}</p></AccordionContent></AccordionItem>})}</Accordion>;
}
