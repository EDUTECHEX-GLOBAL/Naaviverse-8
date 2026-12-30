const mongoose = require("mongoose");

const approvalSchema = new mongoose.Schema(
{
role: {
  type: String,
  enum: ["Partner", "User"], 
  required: true,
},
reason: { type: String, default: "" }, 

businessName:String,
type:String,
email:String,
website:String,

firstName:String,
lastName:String,
position:String,
country:String,

phone:String,
phoneNumber:String,
city:String,
state:String,
pincode:String,
street:String,
description:String,

status:{
type:String,
enum:["pending","approved","rejected","deactivated"],
default:"pending"
},

date:{
type:String
}

},
{timestamps:true}
);

module.exports = mongoose.model("Approval",approvalSchema);