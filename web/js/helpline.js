import { $, esc, openSheet, locate, distance, haversineKm } from './ui.js';
import { icon } from './icons.js';
import { t } from './i18n.js';

const DEPOTS = [
  {
    "division": "Ahmedabad",
    "depot": "Ahmedabd Central Bus Station",
    "phone": "079 - 25463409"
  },
  {
    "division": "Ahmedabad",
    "depot": "Ahmedabd Central Bus Station",
    "phone": "079 - 25463382"
  },
  {
    "division": "Ahmedabad",
    "depot": "Bapunagar Control Point",
    "phone": "079 - 22703083"
  },
  {
    "division": "Ahmedabad",
    "depot": "Paldi Bus Station",
    "phone": "079 - 26589279"
  },
  {
    "division": "Ahmedabad",
    "depot": "Nehrunagar Control Point",
    "phone": "079 - 29603100"
  },
  {
    "division": "Ahmedabad",
    "depot": "Ranip Bus Stand",
    "phone": "079 - 27526877"
  },
  {
    "division": "Ahmedabad",
    "depot": "Chandola Bus Stand",
    "phone": "079 - 25460194"
  },
  {
    "division": "Ahmedabad",
    "depot": "Krishnanagar Bus Stand",
    "phone": "079 - 29603575"
  },
  {
    "division": "Ahmedabad",
    "depot": "Bareja Bus Station",
    "phone": "02718 - 282221"
  },
  {
    "division": "Ahmedabad",
    "depot": "Sanand Bus Station",
    "phone": "02717 - 222049"
  },
  {
    "division": "Ahmedabad",
    "depot": "Viramgam Bus Station",
    "phone": "02715 - 233233"
  },
  {
    "division": "Ahmedabad",
    "depot": "Dhandhuka Bus Station",
    "phone": "02713 - 223045"
  },
  {
    "division": "Ahmedabad",
    "depot": "Bavla Bus Station",
    "phone": "02714 - 232827"
  },
  {
    "division": "Ahmedabad",
    "depot": "Dahegam Bus Sation",
    "phone": "02716 - 232337"
  },
  {
    "division": "Ahmedabad",
    "depot": "Gandhinagar Bus Station",
    "phone": "6359918292"
  },
  {
    "division": "Ahmedabad",
    "depot": "Gandhinagar City Service",
    "phone": "6359918293"
  },
  {
    "division": "Ahmedabad",
    "depot": "Chiloda",
    "phone": "079 - 23273900"
  },
  {
    "division": "Amreli",
    "depot": "Amreli Bus Station",
    "phone": "02792 - 222158"
  },
  {
    "division": "Amreli",
    "depot": "Babra Control Point",
    "phone": "02791 - 233523"
  },
  {
    "division": "Amreli",
    "depot": "Lathi Control Point",
    "phone": "02793 - 251050"
  },
  {
    "division": "Amreli",
    "depot": "Chalala Control Point",
    "phone": "02797 - 251560"
  },
  {
    "division": "Amreli",
    "depot": "Damnagar Control Point",
    "phone": "02793 - 222225"
  },
  {
    "division": "Amreli",
    "depot": "Savarkundla Control Point",
    "phone": "02845 - 222626"
  },
  {
    "division": "Amreli",
    "depot": "Bagsara Bus Station",
    "phone": "02796 - 222061"
  },
  {
    "division": "Amreli",
    "depot": "Vadiya Control Point",
    "phone": "02796 - 273273"
  },
  {
    "division": "Amreli",
    "depot": "Dhari Bus Station",
    "phone": "02797 - 225040"
  },
  {
    "division": "Amreli",
    "depot": "Una Bus Station",
    "phone": "02875 - 221600"
  },
  {
    "division": "Amreli",
    "depot": "Girgadhada Control Point",
    "phone": "02875 - 243220"
  },
  {
    "division": "Amreli",
    "depot": "Rajula Bus Station",
    "phone": "02794 - 222070"
  },
  {
    "division": "Amreli",
    "depot": "Jafrabad Control Point",
    "phone": "02794 - 245100"
  },
  {
    "division": "Amreli",
    "depot": "Kodinar Bus Station",
    "phone": "02795 - 221398"
  },
  {
    "division": "Baroda",
    "depot": "Baroda Central Bus Station",
    "phone": "0265 - 2794700"
  },
  {
    "division": "Baroda",
    "depot": "Panigate Stand",
    "phone": "0265 - 2969292"
  },
  {
    "division": "Baroda",
    "depot": "Makarpura Control Point",
    "phone": "0265 - 2643444"
  },
  {
    "division": "Baroda",
    "depot": "Bodeli Bus Station",
    "phone": "02665 - 262579"
  },
  {
    "division": "Baroda",
    "depot": "Sankheda Control Point",
    "phone": "02665 - 243483"
  },
  {
    "division": "Baroda",
    "depot": "Chhotaudepur Bus Station",
    "phone": "02669 - 232054"
  },
  {
    "division": "Baroda",
    "depot": "Dabhoi Bus Station",
    "phone": "02663 - 256343"
  },
  {
    "division": "Baroda",
    "depot": "Karjan Bus Station",
    "phone": "02666 - 299017"
  },
  {
    "division": "Baroda",
    "depot": "Padra Bus Station",
    "phone": "02662 - 222313"
  },
  {
    "division": "Baroda",
    "depot": "Waghodiya Bus Station",
    "phone": "02668 - 262579"
  },
  {
    "division": "Bhavnagar",
    "depot": "Bhavnagar Bus Station",
    "phone": "0278 - 2424147"
  },
  {
    "division": "Bhavnagar",
    "depot": "Shihor Control Point",
    "phone": "0284 - 6222174"
  },
  {
    "division": "Bhavnagar",
    "depot": "Vallabhipur Control Point",
    "phone": "0284 - 1222465"
  },
  {
    "division": "Bhavnagar",
    "depot": "Umrala Control Point",
    "phone": "0284 - 3235135"
  },
  {
    "division": "Bhavnagar",
    "depot": "Barwala Bus Station",
    "phone": "0271 - 1237450"
  },
  {
    "division": "Bhavnagar",
    "depot": "Botad Bus Station",
    "phone": "0284 - 9251420"
  },
  {
    "division": "Bhavnagar",
    "depot": "Gadhda Bus Station",
    "phone": "0284 - 7253556"
  },
  {
    "division": "Bhavnagar",
    "depot": "Dhasa Control Point",
    "phone": "0284 - 7233044"
  },
  {
    "division": "Bhavnagar",
    "depot": "Gariyadhar Bus Station",
    "phone": "0284 - 3250055"
  },
  {
    "division": "Bhavnagar",
    "depot": "Mahuva Bus Station",
    "phone": "0284 - 4222217"
  },
  {
    "division": "Bhavnagar",
    "depot": "Talaja Bus Station",
    "phone": "0284 - 2222054"
  },
  {
    "division": "Bhavnagar",
    "depot": "Palitana Bus Station",
    "phone": "0284 - 8252168"
  },
  {
    "division": "Bharuch",
    "depot": "Bharuch Bus Station",
    "phone": "02642 - 248609"
  },
  {
    "division": "Bharuch",
    "depot": "GNFC Control Point",
    "phone": "02642 - 232329"
  },
  {
    "division": "Bharuch",
    "depot": "Vagra Control Point",
    "phone": "02641 - 225113"
  },
  {
    "division": "Bharuch",
    "depot": "Jambusar Bus Station",
    "phone": "02644 - 220138"
  },
  {
    "division": "Bharuch",
    "depot": "Zaghdiya Bus Station",
    "phone": "02645 - 220031"
  },
  {
    "division": "Bharuch",
    "depot": "Ankleshwar Bus Station",
    "phone": "02646 - 247030"
  },
  {
    "division": "Bharuch",
    "depot": "GIDC Control Point",
    "phone": "02646 - 223190"
  },
  {
    "division": "Bharuch",
    "depot": "Hansot Control Point",
    "phone": "02646 - 262052"
  },
  {
    "division": "Bharuch",
    "depot": "Valiya Control Point",
    "phone": "02643 - 270660"
  },
  {
    "division": "Bharuch",
    "depot": "Rajpipla Bus Station",
    "phone": "02640 - 220037"
  },
  {
    "division": "Bharuch",
    "depot": "Kevadiya Control Point",
    "phone": "02640 - 232201"
  },
  {
    "division": "Bharuch",
    "depot": "Dediyapada Control Point",
    "phone": "02649 - 235201"
  },
  {
    "division": "Bharuch",
    "depot": "Bharuch Bholav Bus Station",
    "phone": "02642- 299122"
  },
  {
    "division": "Bharuch",
    "depot": "Selamba Control Point",
    "phone": "02649- 299101"
  },
  {
    "division": "Bhuj",
    "depot": "Bhuj Bus Station",
    "phone": "02832 - 220002 /  6359918442"
  },
  {
    "division": "Bhuj",
    "depot": "Mandvi Bus Station",
    "phone": "02834 - 223004"
  },
  {
    "division": "Bhuj",
    "depot": "Mundra Bus Station",
    "phone": "02838 - 222125"
  },
  {
    "division": "Bhuj",
    "depot": "Anjar Bus    Station",
    "phone": "02836 - 242692"
  },
  {
    "division": "Bhuj",
    "depot": "Bhachu Bus    Station",
    "phone": "02837 - 224049"
  },
  {
    "division": "Bhuj",
    "depot": "Rapar Bus    Station",
    "phone": "02830 - 220002"
  },
  {
    "division": "Bhuj",
    "depot": "Naliya Bus    Station",
    "phone": "02831 - 222119"
  },
  {
    "division": "Bhuj",
    "depot": "Nakhtrana    Bus Station",
    "phone": "02835 - 222129"
  },
  {
    "division": "Bhuj",
    "depot": "Gandhidham Control Point",
    "phone": "02836 - 220198"
  },
  {
    "division": "Bhuj",
    "depot": "Aadipur    Control Point",
    "phone": "02836 - 260092"
  },
  {
    "division": "Godhra",
    "depot": "Godhra Bus Station",
    "phone": "02672 - 241923"
  },
  {
    "division": "Godhra",
    "depot": "Vejalpur Control Point",
    "phone": "02676 - 234300"
  },
  {
    "division": "Godhra",
    "depot": "Halol Bus Station",
    "phone": "02676 - 220422"
  },
  {
    "division": "Godhra",
    "depot": "Kalol Control Point",
    "phone": "02676 - 237300"
  },
  {
    "division": "Godhra",
    "depot": "Ghoghamba Control Point",
    "phone": "02678 - 299101"
  },
  {
    "division": "Godhra",
    "depot": "Pavagadh Control Point",
    "phone": "02676 - 245646"
  },
  {
    "division": "Godhra",
    "depot": "Shivrajpur Control Point",
    "phone": "02676 - 243955"
  },
  {
    "division": "Godhra",
    "depot": "Devgadh Bariya Bus Station",
    "phone": "02678 - 220271"
  },
  {
    "division": "Godhra",
    "depot": "Dahod Bus Station",
    "phone": "02673 - 220043"
  },
  {
    "division": "Godhra",
    "depot": "Zalod Bus Station",
    "phone": "02679 - 225152"
  },
  {
    "division": "Godhra",
    "depot": "Limbdi Control Point",
    "phone": "02679 - 236260"
  },
  {
    "division": "Godhra",
    "depot": "Fatehpura Control Point",
    "phone": "02675 - 233024"
  },
  {
    "division": "Godhra",
    "depot": "Santrampur Bus Station",
    "phone": "02675 - 220029"
  },
  {
    "division": "Godhra",
    "depot": "Lunawada Bus Station",
    "phone": "02674 - 250001"
  },
  {
    "division": "Godhra",
    "depot": "Shahera Control Point",
    "phone": "02670 - 226360"
  },
  {
    "division": "Godhra",
    "depot": "Morvahadaf Control Point",
    "phone": "02672 - 299016"
  },
  {
    "division": "Godhra",
    "depot": "LIMKHEDA CONTROL POINT",
    "phone": "02677-299414"
  },
  {
    "division": "Godhra",
    "depot": "DHANPUR CONTROL POINT",
    "phone": "02677-299415"
  },
  {
    "division": "Himmatnagar",
    "depot": "Himmatnagar Bus Station",
    "phone": "02772 - 241233"
  },
  {
    "division": "Himmatnagar",
    "depot": "Motipura Control Point",
    "phone": "02772 - 228233"
  },
  {
    "division": "Himmatnagar",
    "depot": "Modasa Bus Station",
    "phone": "02774 - 246239"
  },
  {
    "division": "Himmatnagar",
    "depot": "Malpur Control Point",
    "phone": "02773 - 223094"
  },
  {
    "division": "Himmatnagar",
    "depot": "Meghraj Control Point",
    "phone": "02773 - 244481"
  },
  {
    "division": "Himmatnagar",
    "depot": "Ider Bus Station",
    "phone": "02778 - 250091"
  },
  {
    "division": "Himmatnagar",
    "depot": "Mansa Bus Station",
    "phone": "02763 - 270016"
  },
  {
    "division": "Himmatnagar",
    "depot": "Charada Control Point",
    "phone": "02763 - 287333"
  },
  {
    "division": "Himmatnagar",
    "depot": "Gozaria Control Point",
    "phone": "02763 - 263016"
  },
  {
    "division": "Himmatnagar",
    "depot": "Bayad Bus Station",
    "phone": "02779 - 222041"
  },
  {
    "division": "Himmatnagar",
    "depot": "Dhansura Control Point",
    "phone": "02779 - 222044"
  },
  {
    "division": "Himmatnagar",
    "depot": "Khedbrahmha Bus Station",
    "phone": "02775 - 220074"
  },
  {
    "division": "Himmatnagar",
    "depot": "Bhiloda Bus Station",
    "phone": "02771 - 232022"
  },
  {
    "division": "Himmatnagar",
    "depot": "Shamlaji Control Point",
    "phone": "02771 - 240123"
  },
  {
    "division": "Himmatnagar",
    "depot": "Prantij Bus Station",
    "phone": "02770 - 230519"
  },
  {
    "division": "Himmatnagar",
    "depot": "Talod Bus Station",
    "phone": "02770 - 220687"
  },
  {
    "division": "Jamnagar",
    "depot": "Jamnagar    Bus Station",
    "phone": "0288 - 2550270"
  },
  {
    "division": "Jamnagar",
    "depot": "Khambhliya    Bus Station",
    "phone": "02833 - 234772"
  },
  {
    "division": "Jamnagar",
    "depot": "Dwarka Bus    Station",
    "phone": "02892 - 234204"
  },
  {
    "division": "Jamnagar",
    "depot": "Dhrol Bus    Station",
    "phone": "02897 - 222030"
  },
  {
    "division": "Jamnagar",
    "depot": "Jamjodhpur    Bus Station",
    "phone": "02898 - 220098"
  },
  {
    "division": "Jamnagar",
    "depot": "Kalawad    Control Point",
    "phone": "02894 - 222093"
  },
  {
    "division": "Jamnagar",
    "depot": "Lalpur    Control Point",
    "phone": "02895 - 273545"
  },
  {
    "division": "Jamnagar",
    "depot": "Viktoriya Control Point",
    "phone": "0288 - 2550275"
  },
  {
    "division": "Jamnagar",
    "depot": "Bhanvad    Control Point",
    "phone": "02896 - 232401"
  },
  {
    "division": "Jamnagar",
    "depot": "Okha    Control Point",
    "phone": "02892 - 262104"
  },
  {
    "division": "Junagadh",
    "depot": "Junagadh Bus Station",
    "phone": "0285 - 2630303"
  },
  {
    "division": "Junagadh",
    "depot": "Visavadar Control Point",
    "phone": "02873 - 222081"
  },
  {
    "division": "Junagadh",
    "depot": "Mendarda Control Point",
    "phone": "02872 - 241330"
  },
  {
    "division": "Junagadh",
    "depot": "Bilkha Control Point",
    "phone": "0285 - 2683002"
  },
  {
    "division": "Junagadh",
    "depot": "Porbandar Bus Station",
    "phone": "02862 - 240959"
  },
  {
    "division": "Junagadh",
    "depot": "Kutiyana Control Point",
    "phone": "02804 - 261333"
  },
  {
    "division": "Junagadh",
    "depot": "Ranavav Control Point",
    "phone": "02801 - 230714"
  },
  {
    "division": "Junagadh",
    "depot": "Veraval Bus Station",
    "phone": "02876 - 221666"
  },
  {
    "division": "Junagadh",
    "depot": "Somnath Control Point",
    "phone": "02876 - 231886"
  },
  {
    "division": "Junagadh",
    "depot": "Talala Control Point",
    "phone": "02877 - 222353"
  },
  {
    "division": "Junagadh",
    "depot": "Upleta Bus Station",
    "phone": "02826 - 221449"
  },
  {
    "division": "Junagadh",
    "depot": "Bhayavadar Control Point",
    "phone": "02826 - 274480"
  },
  {
    "division": "Junagadh",
    "depot": "Keshod Bus Station",
    "phone": "02871 - 236016"
  },
  {
    "division": "Junagadh",
    "depot": "Maliya Hatina Control Point",
    "phone": "02870 - 222238"
  },
  {
    "division": "Junagadh",
    "depot": "Vanthli Control Point",
    "phone": "02872 - 222084"
  },
  {
    "division": "Junagadh",
    "depot": "Dhoraji Bus Station",
    "phone": "02824 - 221845"
  },
  {
    "division": "Junagadh",
    "depot": "Jamkandorna Control Point",
    "phone": "02824 - 271478"
  },
  {
    "division": "Junagadh",
    "depot": "Mangrol Bus Station",
    "phone": "02878 - 222093"
  },
  {
    "division": "Junagadh",
    "depot": "Chorvad Control Point",
    "phone": "02870 - 288200"
  },
  {
    "division": "Junagadh",
    "depot": "Madhavpur Control Point",
    "phone": "02876 - 272446"
  },
  {
    "division": "Junagadh",
    "depot": "Bantva Bus Station",
    "phone": "02874 - 241444"
  },
  {
    "division": "Junagadh",
    "depot": "Manavadar Control Point",
    "phone": "02874 - 221555"
  },
  {
    "division": "Junagadh",
    "depot": "Jetpur Bus Station",
    "phone": "02823 - 220116"
  },
  {
    "division": "Junagadh",
    "depot": "Bhensan Control Point",
    "phone": "02873 - 253442"
  },
  {
    "division": "Mahesana",
    "depot": "Bhechraji    Bus Station",
    "phone": "02734 - 286337"
  },
  {
    "division": "Mahesana",
    "depot": "Chansma    Bus Station",
    "phone": "02734 - 222065"
  },
  {
    "division": "Mahesana",
    "depot": "Harij Bus Stand",
    "phone": "02733 - 222065"
  },
  {
    "division": "Mahesana",
    "depot": "Sami    Control Point",
    "phone": "02733 - 244044"
  },
  {
    "division": "Mahesana",
    "depot": "Kadi Bus    Station",
    "phone": "02764 - 242716"
  },
  {
    "division": "Mahesana",
    "depot": "Kalol Bus    Station",
    "phone": "02764 - 223113"
  },
  {
    "division": "Mahesana",
    "depot": "Kheralu Bus Station",
    "phone": "9898301264"
  },
  {
    "division": "Mahesana",
    "depot": "Mahesana    Old Bus Station",
    "phone": "9429440736"
  },
  {
    "division": "Mahesana",
    "depot": "Mahesana    Bus Port",
    "phone": "9429540736"
  },
  {
    "division": "Mahesana",
    "depot": "Patan Bus    Station",
    "phone": "02766 - 220512"
  },
  {
    "division": "Mahesana",
    "depot": "Ranuj    Control Point",
    "phone": "02766 - 287070"
  },
  {
    "division": "Mahesana",
    "depot": "Unjha Bus    Station",
    "phone": "02767 - 253565"
  },
  {
    "division": "Mahesana",
    "depot": "Vadnagar Old Bus Station",
    "phone": "02761 - 223054"
  },
  {
    "division": "Mahesana",
    "depot": "Vadnagar New Bus Station",
    "phone": "02761 - 222054"
  },
  {
    "division": "Mahesana",
    "depot": "Visnagar    Bus Station",
    "phone": "02765 - 231330"
  },
  {
    "division": "Nadiad",
    "depot": "Nadiad Old Bus Station",
    "phone": "0268 - 2568965"
  },
  {
    "division": "Nadiad",
    "depot": "Nadiad New Bus Station",
    "phone": "0268 - 2566411"
  },
  {
    "division": "Nadiad",
    "depot": "Anand Old Bus Station",
    "phone": "02692 - 252333"
  },
  {
    "division": "Nadiad",
    "depot": "Anand New Bus Station",
    "phone": "02692 - 253293"
  },
  {
    "division": "Nadiad",
    "depot": "Vidhyanagar Control Point",
    "phone": "02692 - 230999"
  },
  {
    "division": "Nadiad",
    "depot": "Borsad Bus Station",
    "phone": "02696 - 220028"
  },
  {
    "division": "Nadiad",
    "depot": "Vasad Control Point",
    "phone": "02692 - 274205"
  },
  {
    "division": "Nadiad",
    "depot": "Bhadran Control Point",
    "phone": "02696 - 288411"
  },
  {
    "division": "Nadiad",
    "depot": "Khambhat Bus Station",
    "phone": "02698 - 220242"
  },
  {
    "division": "Nadiad",
    "depot": "Tarapur Control Point",
    "phone": "02698 - 255627"
  },
  {
    "division": "Nadiad",
    "depot": "Dakor Old Bus Station",
    "phone": "02699 - 244277"
  },
  {
    "division": "Nadiad",
    "depot": "Dakor New Bus Station",
    "phone": "02699 - 245277"
  },
  {
    "division": "Nadiad",
    "depot": "Umreth Control Point",
    "phone": "02692 - 276068"
  },
  {
    "division": "Nadiad",
    "depot": "Thasra Control Point",
    "phone": "02699 - 222046"
  },
  {
    "division": "Nadiad",
    "depot": "Balasinor Bus Station",
    "phone": "02690 - 266026"
  },
  {
    "division": "Nadiad",
    "depot": "Virpur Control Point",
    "phone": "02690 - 278156"
  },
  {
    "division": "Nadiad",
    "depot": "Sevaliya Control Point",
    "phone": "02699 - 233316"
  },
  {
    "division": "Nadiad",
    "depot": "Kheda Bus Station",
    "phone": "02694 - 222034"
  },
  {
    "division": "Nadiad",
    "depot": "Mahemdavad Control Point",
    "phone": "02694 - 244137"
  },
  {
    "division": "Nadiad",
    "depot": "Kapadvanj Bus Station",
    "phone": "02691 - 252816"
  },
  {
    "division": "Nadiad",
    "depot": "Mahudha Bus Station",
    "phone": "0268 - 2572526"
  },
  {
    "division": "Nadiad",
    "depot": "Kathlal Control Point",
    "phone": "02691 - 243476"
  },
  {
    "division": "Nadiad",
    "depot": "Matar Bus Station",
    "phone": "02694 - 285536"
  },
  {
    "division": "Nadiad",
    "depot": "Petlad Bus Station",
    "phone": "02697 - 224371"
  },
  {
    "division": "Nadiad",
    "depot": "Dharmaj Control Point",
    "phone": "02697 - 244245"
  },
  {
    "division": "Nadiad",
    "depot": "Sojitra Control Point",
    "phone": "02697 - 233255"
  },
  {
    "division": "Palanpur",
    "depot": "Palanpur Bus Port New",
    "phone": "02742 - 252339"
  },
  {
    "division": "Palanpur",
    "depot": "Palanpur Bus Station",
    "phone": "02742 - 299100"
  },
  {
    "division": "Palanpur",
    "depot": "Vadgam    Control Point",
    "phone": "02739 - 261520"
  },
  {
    "division": "Palanpur",
    "depot": "Ambaji Bus    Station",
    "phone": "02749 - 262141"
  },
  {
    "division": "Palanpur",
    "depot": "Danta    Control Point",
    "phone": "02749 - 278172"
  },
  {
    "division": "Palanpur",
    "depot": "Deesa Bus Station",
    "phone": "02744 - 221600"
  },
  {
    "division": "Palanpur",
    "depot": "Dhanera    Control Point",
    "phone": "02748 - 222900"
  },
  {
    "division": "Palanpur",
    "depot": "Tharad Bus    Station",
    "phone": "02737 - 222008"
  },
  {
    "division": "Palanpur",
    "depot": "Vav    Control Point",
    "phone": "02740 - 227708"
  },
  {
    "division": "Palanpur",
    "depot": "Lakhni    Control Point",
    "phone": "02744 - 256050"
  },
  {
    "division": "Palanpur",
    "depot": "Diyodar    Bus Station",
    "phone": "02735 - 244453"
  },
  {
    "division": "Palanpur",
    "depot": "Thara    Control Point",
    "phone": "02747 - 222023"
  },
  {
    "division": "Palanpur",
    "depot": "Siddhpur    Bus Station",
    "phone": "02767 - 220056"
  },
  {
    "division": "Palanpur",
    "depot": "Radhanpur    Bus Station",
    "phone": "02746 - 275388"
  },
  {
    "division": "Rajkot",
    "depot": "Rajkot Bus Port - 1",
    "phone": "02812 - 235025"
  },
  {
    "division": "Rajkot",
    "depot": "Rajkot Bus Port - 2",
    "phone": "02812 - 235026"
  },
  {
    "division": "Rajkot",
    "depot": "Rajkot Volvo",
    "phone": "6359918715"
  },
  {
    "division": "Rajkot",
    "depot": "Rajkot Madhapar Control Point",
    "phone": ""
  },
  {
    "division": "Rajkot",
    "depot": "Paddhari Control Point",
    "phone": "02820 - 233330"
  },
  {
    "division": "Rajkot",
    "depot": "Gondal Bus Station",
    "phone": "02825 - 220296"
  },
  {
    "division": "Rajkot",
    "depot": "Virpur Control Point",
    "phone": "02823 - 281539"
  },
  {
    "division": "Rajkot",
    "depot": "Morbi Old Bus Station",
    "phone": "02822 - 230701"
  },
  {
    "division": "Rajkot",
    "depot": "Morbi New Bus Station",
    "phone": "02822 - 230702"
  },
  {
    "division": "Rajkot",
    "depot": "Tankara Control Point",
    "phone": "02822 - 299305"
  },
  {
    "division": "Rajkot",
    "depot": "Jasdan Bus Station",
    "phone": "02821 - 220220"
  },
  {
    "division": "Rajkot",
    "depot": "Aatkot Control Point",
    "phone": "02821 - 288722"
  },
  {
    "division": "Rajkot",
    "depot": "Wankaner Bus Station",
    "phone": "02828 - 220558"
  },
  {
    "division": "Rajkot",
    "depot": "Dhrangadhra Bus Station",
    "phone": "02754 - 226954"
  },
  {
    "division": "Rajkot",
    "depot": "Halvad Control Point",
    "phone": "02758 - 261455"
  },
  {
    "division": "Rajkot",
    "depot": "Limbdi Bus Station",
    "phone": "02753 - 296183"
  },
  {
    "division": "Rajkot",
    "depot": "Sayla Control Point",
    "phone": "02755 - 220624"
  },
  {
    "division": "Rajkot",
    "depot": "Surendranagar Bus Station",
    "phone": "02752 - 221152"
  },
  {
    "division": "Rajkot",
    "depot": "Chotila Bus Station",
    "phone": "02751 - 280313"
  },
  {
    "division": "Rajkot",
    "depot": "Chotila Highway Control Point",
    "phone": "02751 - 280013"
  },
  {
    "division": "Surat",
    "depot": "Surat Central Bus station",
    "phone": "0261 - 2422006"
  },
  {
    "division": "Surat",
    "depot": "Udhna Control Point",
    "phone": "0261 - 2273621"
  },
  {
    "division": "Surat",
    "depot": "Kamrej Control Point",
    "phone": "02621 - 254880"
  },
  {
    "division": "Surat",
    "depot": "Bardoli Bus Station",
    "phone": "02622 - 220188"
  },
  {
    "division": "Surat",
    "depot": "Bardoli Liniyar Bus Station",
    "phone": "02622 - 223733"
  },
  {
    "division": "Surat",
    "depot": "Mahuva Control Point",
    "phone": "02625 - 255740"
  },
  {
    "division": "Surat",
    "depot": "Valod Control Point",
    "phone": "02625 - 222056"
  },
  {
    "division": "Surat",
    "depot": "Mandvi Bus Station",
    "phone": "02623 - 221060"
  },
  {
    "division": "Surat",
    "depot": "Madhi Control Point",
    "phone": "02622 - 242079"
  },
  {
    "division": "Surat",
    "depot": "Olpad Bus Station",
    "phone": "02621 - 222034"
  },
  {
    "division": "Surat",
    "depot": "Adajan Control Point",
    "phone": "0261 - 2268499"
  },
  {
    "division": "Surat",
    "depot": "Kathor Control Point",
    "phone": "02621 - 256234"
  },
  {
    "division": "Surat",
    "depot": "Songadh Bus Station",
    "phone": "02624 - 222057"
  },
  {
    "division": "Surat",
    "depot": "Vyara Control Point",
    "phone": "02626 - 220092"
  },
  {
    "division": "Valsad",
    "depot": "Ahwa Bus Station",
    "phone": "02631 - 220030"
  },
  {
    "division": "Valsad",
    "depot": "Vaghai Control Point",
    "phone": "02631 - 246425"
  },
  {
    "division": "Valsad",
    "depot": "Saputara Conrtol Point",
    "phone": "02631 - 237279"
  },
  {
    "division": "Valsad",
    "depot": "Bilimora Bus Station",
    "phone": "02634 - 284414"
  },
  {
    "division": "Valsad",
    "depot": "Chikhli Control Point",
    "phone": "02634 - 232388"
  },
  {
    "division": "Valsad",
    "depot": "Gandevi Control Point",
    "phone": "02634 - 262325"
  },
  {
    "division": "Valsad",
    "depot": "Vansada Control Point",
    "phone": "02630 - 222413"
  },
  {
    "division": "Valsad",
    "depot": "Dharampur Bus Station",
    "phone": "02633 - 242023"
  },
  {
    "division": "Valsad",
    "depot": "Kaprada Control Point",
    "phone": "02633 - 220023"
  },
  {
    "division": "Valsad",
    "depot": "Valsad Bus Station",
    "phone": "02632 - 244161"
  },
  {
    "division": "Valsad",
    "depot": "Pardi Control Point",
    "phone": "0260 - 2373070"
  },
  {
    "division": "Valsad",
    "depot": "Vapi Bus Station",
    "phone": "0260 - 2465731"
  },
  {
    "division": "Valsad",
    "depot": "Nargol Control Point",
    "phone": "0260 - 2597223"
  },
  {
    "division": "Valsad",
    "depot": "Umargam Control Point",
    "phone": "0260 - 2562227"
  },
  {
    "division": "Valsad",
    "depot": "Selvas Control Point",
    "phone": "0260 - 2642830"
  },
  {
    "division": "Valsad",
    "depot": "Navsari Bus Station",
    "phone": "02637 - 258976"
  }
];

const DIVISION_COORDS = {
  Ahmedabad: { lat: 23.0225, lng: 72.5714 },
  Amreli: { lat: 21.6032, lng: 71.2221 },
  Baroda: { lat: 22.3072, lng: 73.1812 },
  Bhavnagar: { lat: 21.7645, lng: 72.1519 },
  Bharuch: { lat: 21.7051, lng: 72.9959 },
  Bhuj: { lat: 23.2420, lng: 69.6669 },
  Godhra: { lat: 22.7758, lng: 73.6149 },
  Himmatnagar: { lat: 23.5977, lng: 72.9698 },
  Jamnagar: { lat: 22.4707, lng: 70.0577 },
  Junagadh: { lat: 21.5222, lng: 70.4579 },
  Mehsana: { lat: 23.5880, lng: 72.3693 },
  Nadiad: { lat: 22.6916, lng: 72.8634 },
  Palanpur: { lat: 24.1724, lng: 72.4346 },
  Rajkot: { lat: 22.3039, lng: 70.8022 },
  Surat: { lat: 21.1702, lng: 72.8311 },
  Valsad: { lat: 20.5992, lng: 72.9342 },
};

let userCoords = null;

export async function open() {
  const body = document.createElement('div');
  body.className = 'helpline-dir flow';
  body.innerHTML = `
    <div class="card pad" style="background:var(--surface-2);border:1px solid var(--line);margin-bottom:var(--space-2);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="row-glyph" style="color:var(--brand);">${icon('phone')}</span>
        <div>
          <div style="font-weight:700;font-size:calc(14.5px*var(--step));">${esc(t('centralHelpline'))}</div>
          <div style="font-size:calc(12px*var(--step));color:var(--ink-3);">${esc(t('tollFree'))} (24x7)</div>
        </div>
      </div>
      <a href="tel:1800233666666" class="btn sm" style="text-decoration:none;white-space:nowrap;padding:0 12px;margin-left:auto;">
        ${icon('phone', 'i i-sm')} 1800 233 666666
      </a>
    </div>

    <div class="field" style="margin-bottom: var(--space-2);">
      <span class="lead">${icon('search')}</span>
      <input type="search" id="helpline-search" class="input" placeholder="${esc(t('searchDepot'))}" autocomplete="off" />
    </div>
    <div class="list" id="helpline-list"></div>
  `;

  const getListWithDistance = () => {
    return DEPOTS.map((d) => {
      const coords = DIVISION_COORDS[d.division];
      const dist = (userCoords && coords)
        ? haversineKm(userCoords.lat, userCoords.lng, coords.lat, coords.lng)
        : null;
      return { ...d, distKm: dist };
    });
  };

  const render = (query) => {
    const list = $('#helpline-list', body);
    if (!list) return;
    const q = (query || '').toLowerCase().trim();
    
    let items = getListWithDistance();
    if (userCoords) {
      items.sort((a, b) => (a.distKm ?? 9999) - (b.distKm ?? 9999));
    }

    const filtered = items.filter((d) =>
      !q || d.depot.toLowerCase().includes(q) || d.division.toLowerCase().includes(q) || d.phone.includes(q)
    );

    if (filtered.length === 0) {
      list.innerHTML = `<div class="pad-3" style="text-align:center;color:var(--ink-3);">${esc(t('noBuses'))}</div>`;
      return;
    }

    let html = '';
    for (const d of filtered) {
      const tel = d.phone.split('/')[0].replace(/[^0-9+]/g, '');
      html += `
        <div class="list-row" style="padding:10px 14px;">
          <span class="row-glyph">${icon('phone')}</span>
          <span class="lbl" style="min-width:0;">
            <span style="font-weight:600;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(d.depot)}</span>
            <span class="hint" style="display:flex;align-items:center;gap:6px;margin-top:2px;">
              ${esc(d.division)}
              ${d.distKm != null ? `<span style="color:var(--brand);font-weight:600;">· ${esc(distance(d.distKm))} ${esc(t('awayFromYou'))}</span>` : ''}
            </span>
          </span>
          <a href="tel:${tel}" class="btn sm ghost" style="margin-left:auto;text-decoration:none;white-space:nowrap;flex:none;font-weight:600;">
            ${icon('phone', 'i i-sm')} ${esc(d.phone)}
          </a>
        </div>
      `;
    }
    
    list.innerHTML = html;
  };

  openSheet({
    title: t('helplineDir'),
    body,
  });

  const input = $('#helpline-search', body);
  input?.addEventListener('input', () => render(input.value));
  render('');

  // Gracefully fetch user location to sort by nearest distance
  if (!userCoords) {
    locate({ timeout: 4000 }).then((pos) => {
      userCoords = { lat: pos.lat, lng: pos.lng };
      render(input?.value || '');
    }).catch(() => { /* silent fallback */ });
  }
}
