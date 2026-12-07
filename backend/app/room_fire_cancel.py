"""Server-only cancellation for verified system incidents."""
import argparse


def main():
    parser=argparse.ArgumentParser()

    parser.add_argument("--campaign-id",required=True)
    parser.add_argument("--incident",required=True)
    parser.add_argument("--apply",action="store_true")

    args=parser.parse_args()

    if not args.apply:
        print("No changes: explicit --apply required")
        return

    from .db import SessionLocal
    from . import room_routes
    from .room_fire_service import cancel_system_campaign

    with SessionLocal() as db:
        changed=cancel_system_campaign(
            db,args.campaign_id,args.incident
        )
        db.commit()

    print("Cancelled" if changed else "No change")


if __name__=="__main__":
    main()
