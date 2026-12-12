import {US_STATES} from '../data/cities.js';
// A deliberately bounded offline query interpreter, not a generative AI.
export function interpretFoodQuery(input){
 let text=String(input||'').trim(),radius=null,state='',nearby=false,unvisited=false;
 const within=text.match(/\b(?:within|under|less than)\s+(\d{1,3})\s*(?:miles?|mi)\b/i);
 if(within&&+within[1]>=1&&+within[1]<=250){radius=+within[1];nearby=true;text=text.replace(within[0],' ');}
 if(/\b(?:near me|nearby|around me)\b/i.test(text)){nearby=true;text=text.replace(/\b(?:near me|nearby|around me)\b/gi,' ');}
 if(/\b(?:unvisited|not visited|haven't visited)\b/i.test(text)){unvisited=true;text=text.replace(/\b(?:unvisited|not visited|haven't visited)\b/gi,' ');}
 // Only interpret explicit trailing state names or uppercase state abbreviations.
 const tail=text.match(/\b(?:in|around)\s+([A-Za-z ]+?)\s*$/i);
 if(tail){const val=tail[1].trim();const k=Object.keys(US_STATES).find(k=>US_STATES[k].toLowerCase()===val.toLowerCase()||k===val);if(k){state=k;text=text.slice(0,tail.index);}}
 text=text.replace(/^\s*(?:show me|find me|find|show|where can i get|where can i find|i want to try|i want)\s+/i,'').replace(/\b(?:restaurants|places|spots)\s+(?:for|that serve|serving)\s+/gi,' ').replace(/\s+/g,' ').trim();
 return {query:text,nearby,radius,state,unvisited};
}
