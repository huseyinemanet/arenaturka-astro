import {imageLoadingAttributes} from '../lib/control-attributes';
import {Attachment, AttachmentMedia, AttachmentContent, AttachmentTitle, AttachmentDescription, AttachmentTrigger} from './ui/attachment';
type Props = {id:string;name:string;cover:string;count:number;usageCount:number};
export default function AlbumAttachmentCard({id,name,cover,count,usageCount}:Props) {
 const description=`${count} fotoğraf · ${usageCount} içerikte kullanılıyor`;
 return <Attachment orientation="vertical" className="media-attachment w-full has-data-[slot=attachment-content]:w-full">
  <AttachmentMedia variant="image">{cover?<img {...imageLoadingAttributes({src:cover})} alt="" loading="lazy" decoding="async"/>:<span className="text-sm text-muted-foreground">Boş albüm</span>}</AttachmentMedia>
  <AttachmentContent><AttachmentTitle title={name}>{name}</AttachmentTitle><AttachmentDescription title={description}>{description}</AttachmentDescription></AttachmentContent>
  <AttachmentTrigger render={<a href={'/admin/medya/albumler/'+id} aria-label={'Albümü düzenle: '+name}/>}/>
 </Attachment>;
}
