import { useParams } from "react-router-dom";
import UserDetailsPanel from "../../components/users/UserDetailsPanel";
import LedgerEntries from "../../components/treasury/LedgerEntries";

const UserDetails = () => {
    const { userId } = useParams();
    return (
        <div className="pb-20">
            <UserDetailsPanel />
            {userId && (
                <div className="mt-8">
                    <LedgerEntries key={userId} ownerId={userId} title="Money ledger (wallet and held earnings)" />
                </div>
            )}
        </div>
    );
};

export default UserDetails;
