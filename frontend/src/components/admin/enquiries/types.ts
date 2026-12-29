import type { paths } from '../../../api/schema'

type Json<T> = T extends { content: { 'application/json': infer J } } ? J : never

export type EnquiryStats = Json<paths['/admin/enquiries/stats']['get']['responses'][200]>
export type EnquiryChannel = EnquiryStats['channels'][number]
export type PhoneOtpState = EnquiryStats['phoneOtp']
export type EnquiryList = Json<paths['/admin/enquiries']['get']['responses'][200]>
export type EnquiryListItem = EnquiryList['items'][number]
export type EnquiryQuery = NonNullable<paths['/admin/enquiries']['get']['parameters']['query']>
export type Enquiry = Json<paths['/admin/enquiries/{id}']['get']['responses'][200]>['enquiry']
export type EnquiryStatus = Enquiry['status']
export type EnquirySource = Enquiry['source']
export type ChannelName = EnquiryChannel['channel']
export type DeliveryStatus = Enquiry['deliveries'][number]['status']
export type EnquiryPatch = NonNullable<
  paths['/admin/enquiries/{id}']['patch']['requestBody']
>['content']['application/json']
/** GET /admin/staff-options: active staff (id, name, role) by name, for the assignee choices. */
export type StaffOptions = Json<paths['/admin/staff-options']['get']['responses'][200]>
