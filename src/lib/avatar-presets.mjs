import {one} from './db.mjs';

// Reuse the site's shipped character artwork; no third-party requests at runtime.
export const avatarPresets=[
 ['snake','Big Boss','Metal Gear Solid V',1],
 ['scorpion','Scorpion','Mortal Kombat',7],
 ['gordon','Gordon Freeman','Half-Life',9],
 ['rayman','Rayman','Rayman',16],
 ['leon','Leon Kennedy','Resident Evil',68],
 ['duke','Duke Nukem','Duke Nukem',20],
 ['master-chief','Master Chief','Halo',22],
 ['lara','Lara Croft','Tomb Raider',25],
 ['arthur','Arthur Morgan','Red Dead Redemption 2',27],
 ['big-daddy','Big Daddy','BioShock',28],
 ['link','Link','The Legend of Zelda',30],
 ['kratos','Kratos','God of War',31],
 ['aloy','Aloy','Horizon',32],
 ['pacman','Pac-Man','Pac-Man',33],
 ['sam','Sam Fisher','Splinter Cell',34],
 ['ryu','Ryu','Street Fighter',58],
 ['geralt','Geralt','The Witcher',50],
 ['tracer','Tracer','Overwatch',60],
 ['ratchet','Ratchet','Ratchet & Clank',63],
 ['sonic','Sonic','Sonic the Hedgehog',71],
 ['doom','Doom Slayer','DOOM',74],
 ['agent47','Agent 47','Hitman',79],
 ['ezio','Ezio Auditore',"Assassin’s Creed",91],
 ['isaac','Isaac Clarke','Dead Space',108],
].map(([key,name,game,file])=>({key,name,game,src:`/tema/avatars/${file}.jpg`,thumbnail:`/tema/avatars/thumbs/${file}.jpg.webp`}));
export const avatarPreset=key=>avatarPresets.find(p=>p.key===key);
export const selectedAvatarPreset=id=>one('SELECT preset_key FROM member_avatar_presets WHERE member_id=?',id)?.preset_key||'';
