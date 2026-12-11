import {imageLoadingAttributes} from '../lib/control-attributes';
import {Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentActions, AttachmentTrigger} from './ui/attachment';
import MediaRowActions from './MediaRowActions';
type Props = {canDelete?:boolean;id:number;name:string;title:string;alt:string;preview:string;url:string;mime:string;size:number;csrf:string};
export default function MediaAttachmentCard({canDelete=false,id,name,title,alt,preview,url,mime,size,csrf}:Props) {
 const format=mime.split('/')[1]?.toUpperCase() || 'GÖRSEL';
 const bytes=size>=1024*1024 ? `${(size/(1024*1024)).toLocaleString('tr-TR',{maximumFractionDigits:1})} MB` : `${Math.max(1,Math.round(size/1024))} KB`;
 return <Attachment orientation="vertical" className="media-attachment w-full has-data-[slot=attachment-content]:w-full">
  <AttachmentMedia variant="image"><img {...imageLoadingAttributes({src:preview})} alt={alt || title || name} loading="lazy" decoding="async"/></AttachmentMedia>
  <AttachmentContent><AttachmentTitle title={title || name}>{title || name}</AttachmentTitle><AttachmentDescription>{format} · {bytes}</AttachmentDescription></AttachmentContent>
  <AttachmentActions><MediaRowActions canDelete={canDelete} compact id={id} name={name} url={url} csrf={csrf}/></AttachmentActions>
  <AttachmentTrigger render={<a href={'/admin/medya/'+id} aria-label={'Görseli düzenle: '+(title || name)}/>}/>
 </Attachment>;
}
