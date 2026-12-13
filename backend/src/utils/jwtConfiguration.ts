export function jwtSecret(){
 const value=process.env.JWT_SECRET;
 if(!value||value.length<32)throw new Error("JWT_SECRET must contain at least 32 characters");
 return value;
}
