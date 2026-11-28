package com.alphastudio.mobile;
import java.net.URI;
/** Shared by Android and the desktop build's protocol tests. */
public final class PairingAddress {
 public final String origin,url;
 private PairingAddress(String origin,String url){this.origin=origin;this.url=url;}
 public static String origin(String value){
  try{if(value==null||value.length()>500)throw new IllegalArgumentException();URI uri=new URI(value);String host=uri.getHost();if(!"https".equals(uri.getScheme())||host==null||!(host.endsWith(".ts.net")||host.matches("[a-z0-9]+(-[a-z0-9]+)*\\.trycloudflare\\.com"))||uri.getUserInfo()!=null||(uri.getPort()!=-1&&uri.getPort()!=443)||!(uri.getPath().isEmpty()||"/".equals(uri.getPath()))||uri.getRawQuery()!=null||uri.getRawFragment()!=null)throw new IllegalArgumentException();return "https://"+host;}catch(Exception e){throw new IllegalArgumentException("Invalid private pairing address");}
 }
 public static PairingAddress parse(String value){try{if(value==null||value.length()>500)throw new IllegalArgumentException();URI uri=new URI(value.trim());String fragment=uri.getRawFragment();if(fragment==null||!fragment.matches("pair=[a-f0-9]{48}"))throw new IllegalArgumentException();String base=origin(new URI(uri.getScheme(),uri.getAuthority(),uri.getPath(),uri.getQuery(),null).toString());return new PairingAddress(base,base+"/#"+fragment);}catch(Exception e){throw new IllegalArgumentException("Invalid QR pairing link");}}
}
