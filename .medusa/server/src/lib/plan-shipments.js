"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.planShipments = void 0;
const build_order_1 = require("./build-order");
const tracking_1 = require("./tracking");
/**
 * Which open fulfillments ODM has dispatched, and the workflow input that
 * marks each shipped. Fulfillments without an ODM reference, an order, or a
 * processed record are left for the next run.
 *
 * ODM lists a cancelled order among its processed orders, under the same
 * reference and with no cancelled flag. When a fulfillment is cancelled and
 * re-sent, the new push keeps that reference, so matching by reference alone
 * would mark it shipped (with no tracking) on the next run. A fulfillment
 * that knows its ODM order number only matches that order.
 */
const planShipments = (fulfillments, processedByReference) => fulfillments.flatMap((fulfillment) => {
    const data = (fulfillment.data ?? {});
    const reference = data.odReference;
    const orderId = fulfillment.order?.id;
    if (!reference || !orderId)
        return [];
    const processed = processedByReference.get(reference);
    if (!processed)
        return [];
    if (data.odOrderNumber && String(processed.NumOrderId) !== String(data.odOrderNumber))
        return [];
    const trackingNumber = (processed.TrackingNumber ?? "").trim();
    const { courier, trackingUrl } = (0, tracking_1.courierFor)(processed.ServiceName, trackingNumber);
    const items = (fulfillment.items ?? [])
        .filter((item) => Boolean(item.line_item_id))
        // Query returns quantities as BigNumber; Number() of one is NaN.
        .map((item) => ({ id: item.line_item_id, quantity: (0, build_order_1.toNumber)(item.quantity ?? 0) }));
    return [
        {
            reference,
            input: {
                order_id: orderId,
                fulfillment_id: fulfillment.id,
                items,
                data: {
                    ...data,
                    odServiceName: processed.ServiceName ?? courier,
                    odCourier: courier,
                    odTrackingNumber: trackingNumber || undefined,
                    odProcessedAt: processed.ProcessedDateTime ?? undefined,
                },
                tracking_number: trackingNumber,
                tracking_url: trackingUrl ?? "",
            },
        },
    ];
});
exports.planShipments = planShipments;
//# sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozLCJmaWxlIjoicGxhbi1zaGlwbWVudHMuanMiLCJzb3VyY2VSb290IjoiIiwic291cmNlcyI6WyIuLi8uLi8uLi8uLi9zcmMvbGliL3BsYW4tc2hpcG1lbnRzLnRzIl0sIm5hbWVzIjpbXSwibWFwcGluZ3MiOiI7OztBQUVBLCtDQUF3QztBQUV4Qyx5Q0FBdUM7QUFldkM7Ozs7Ozs7Ozs7R0FVRztBQUNJLE1BQU0sYUFBYSxHQUFHLENBQzNCLFlBQXdDLEVBQ3hDLG9CQUF5RCxFQUN0QyxFQUFFLENBQ3JCLFlBQVksQ0FBQyxPQUFPLENBQUMsQ0FBQyxXQUFXLEVBQXFCLEVBQUU7SUFDdEQsTUFBTSxJQUFJLEdBQUcsQ0FBQyxXQUFXLENBQUMsSUFBSSxJQUFJLEVBQUUsQ0FBMkQsQ0FBQTtJQUMvRixNQUFNLFNBQVMsR0FBRyxJQUFJLENBQUMsV0FBVyxDQUFBO0lBQ2xDLE1BQU0sT0FBTyxHQUFHLFdBQVcsQ0FBQyxLQUFLLEVBQUUsRUFBRSxDQUFBO0lBQ3JDLElBQUksQ0FBQyxTQUFTLElBQUksQ0FBQyxPQUFPO1FBQUUsT0FBTyxFQUFFLENBQUE7SUFDckMsTUFBTSxTQUFTLEdBQUcsb0JBQW9CLENBQUMsR0FBRyxDQUFDLFNBQVMsQ0FBQyxDQUFBO0lBQ3JELElBQUksQ0FBQyxTQUFTO1FBQUUsT0FBTyxFQUFFLENBQUE7SUFDekIsSUFBSSxJQUFJLENBQUMsYUFBYSxJQUFJLE1BQU0sQ0FBQyxTQUFTLENBQUMsVUFBVSxDQUFDLEtBQUssTUFBTSxDQUFDLElBQUksQ0FBQyxhQUFhLENBQUM7UUFBRSxPQUFPLEVBQUUsQ0FBQTtJQUVoRyxNQUFNLGNBQWMsR0FBRyxDQUFDLFNBQVMsQ0FBQyxjQUFjLElBQUksRUFBRSxDQUFDLENBQUMsSUFBSSxFQUFFLENBQUE7SUFDOUQsTUFBTSxFQUFFLE9BQU8sRUFBRSxXQUFXLEVBQUUsR0FBRyxJQUFBLHFCQUFVLEVBQUMsU0FBUyxDQUFDLFdBQVcsRUFBRSxjQUFjLENBQUMsQ0FBQTtJQUNsRixNQUFNLEtBQUssR0FBRyxDQUFDLFdBQVcsQ0FBQyxLQUFLLElBQUksRUFBRSxDQUFDO1NBQ3BDLE1BQU0sQ0FBQyxDQUFDLElBQUksRUFBd0QsRUFBRSxDQUFDLE9BQU8sQ0FBQyxJQUFJLENBQUMsWUFBWSxDQUFDLENBQUM7UUFDbkcsaUVBQWlFO1NBQ2hFLEdBQUcsQ0FBQyxDQUFDLElBQUksRUFBRSxFQUFFLENBQUMsQ0FBQyxFQUFFLEVBQUUsRUFBRSxJQUFJLENBQUMsWUFBWSxFQUFFLFFBQVEsRUFBRSxJQUFBLHNCQUFRLEVBQUMsSUFBSSxDQUFDLFFBQVEsSUFBSSxDQUFDLENBQUMsRUFBRSxDQUFDLENBQUMsQ0FBQTtJQUVyRixPQUFPO1FBQ0w7WUFDRSxTQUFTO1lBQ1QsS0FBSyxFQUFFO2dCQUNMLFFBQVEsRUFBRSxPQUFPO2dCQUNqQixjQUFjLEVBQUUsV0FBVyxDQUFDLEVBQUU7Z0JBQzlCLEtBQUs7Z0JBQ0wsSUFBSSxFQUFFO29CQUNKLEdBQUcsSUFBSTtvQkFDUCxhQUFhLEVBQUUsU0FBUyxDQUFDLFdBQVcsSUFBSSxPQUFPO29CQUMvQyxTQUFTLEVBQUUsT0FBTztvQkFDbEIsZ0JBQWdCLEVBQUUsY0FBYyxJQUFJLFNBQVM7b0JBQzdDLGFBQWEsRUFBRSxTQUFTLENBQUMsaUJBQWlCLElBQUksU0FBUztpQkFDeEQ7Z0JBQ0QsZUFBZSxFQUFFLGNBQWM7Z0JBQy9CLFlBQVksRUFBRSxXQUFXLElBQUksRUFBRTthQUNoQztTQUNGO0tBQ0YsQ0FBQTtBQUNILENBQUMsQ0FBQyxDQUFBO0FBdkNTLFFBQUEsYUFBYSxpQkF1Q3RCIn0=