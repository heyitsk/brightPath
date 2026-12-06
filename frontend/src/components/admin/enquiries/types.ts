import type { paths } from '../../../api/schema'

type Json<T> = T extends { content: { 'application/json': infer J } } ? J : never

export type EnquiryStats = Json<paths['/admin/enquiries/stats']['get']['responses'][200]>
export type EnquiryChannel = EnquiryStats['channels'][number]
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
export type StaffList = Json<paths['/admin/users']['get']['responses'][200]>
